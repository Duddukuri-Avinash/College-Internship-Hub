import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { moderationDecisionSchema } from '@/lib/student-activity-moderation'

type ContentType = 'activity' | 'event'

function parseId(rawId: string): { contentType: ContentType; id: number } {
  const match = /^(activity|event)-([1-9]\d*)$/.exec(rawId)
  if (!match) throw new ApiError('Report not found.', 404)
  const id = Number(match[2])
  if (!Number.isSafeInteger(id)) throw new ApiError('Report not found.', 404)
  return { contentType: match[1] as ContentType, id }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
    const { contentType, id } = parseId((await context.params).id)
    const input = moderationDecisionSchema.parse(await readJson(request))
    const reportTable = contentType === 'activity' ? 'student_activity_reports' : 'student_contest_reports'
    const postTable = contentType === 'activity' ? 'student_activity_posts' : 'student_contest_posts'
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const current = await transaction.request()
        .input('id', sql.Int, id)
        .query<{ post_id: number; status: string }>(`
          SELECT post_id, status
          FROM ${reportTable} WITH (UPDLOCK, ROWLOCK)
          WHERE id = @id
        `)
      const report = current.recordset[0]
      if (!report) throw new ApiError('Report not found.', 404)
      if (report.status !== 'Pending') throw new ApiError('This report has already been reviewed.', 409)

      await transaction.request()
        .input('id', sql.Int, id)
        .input('decision', sql.VarChar(20), input.decision)
        .input('note', sql.NVarChar(1000), input.note)
        .input('reviewerId', sql.Int, user.id)
        .query(`
          UPDATE ${reportTable}
          SET status = 'Resolved', decision = @decision, review_note = @note,
              reviewed_by_user_id = @reviewerId, reviewed_at = GETUTCDATE()
          WHERE id = @id AND status = 'Pending'
        `)

      if (input.decision === 'Removed') {
        await transaction.request()
          .input('postId', sql.Int, report.post_id)
          .query(`UPDATE ${postTable} SET is_hidden = 1 WHERE id = @postId`)
        await transaction.request()
          .input('postId', sql.Int, report.post_id)
          .input('note', sql.NVarChar(1000), input.note)
          .input('reviewerId', sql.Int, user.id)
          .query(`
            UPDATE ${reportTable}
            SET status = 'Resolved', decision = 'Removed', review_note = @note,
                reviewed_by_user_id = @reviewerId, reviewed_at = GETUTCDATE()
            WHERE post_id = @postId AND status = 'Pending'
          `)
      }

      await transaction.request()
        .input('actorUserId', sql.Int, user.id)
        .input('action', sql.VarChar(200), input.decision === 'Removed' ? 'Removed reported student post' : 'Dismissed student post report')
        .input('targetId', sql.VarChar(80), `${contentType}-${report.post_id}`)
        .input('details', sql.NVarChar(sql.MAX), JSON.stringify({
          reportId: `${contentType}-${id}`,
          decision: input.decision,
          note: input.note,
        }))
        .query(`
          INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, details, created_at)
          VALUES (@actorUserId, 'admin', @action, 'Moderation', @targetId, @details, GETUTCDATE())
        `)

      await transaction.commit()
      return NextResponse.json({ id: `${contentType}-${id}`, status: 'Resolved', decision: input.decision })
    } catch (error) {
      await transaction.rollback()
      throw error
    }
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Choose a decision and add a review note of at least 5 characters.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin moderation decision failed')
  }
}
