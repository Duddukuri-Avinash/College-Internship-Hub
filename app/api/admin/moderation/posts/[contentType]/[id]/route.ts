import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const removalSchema = z.object({
  note: z.string().trim().min(5).max(1000),
})

type ContentType = 'activity' | 'event'

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Post not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Post not found.', 404)
  return id
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ contentType: string; id: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
    const params = await context.params
    if (params.contentType !== 'activity' && params.contentType !== 'event') {
      throw new ApiError('Post not found.', 404)
    }
    const contentType: ContentType = params.contentType
    const id = parseId(params.id)
    const { note } = removalSchema.parse(await readJson(request))
    const postTable = contentType === 'activity' ? 'student_activity_posts' : 'student_contest_posts'
    const reportTable = contentType === 'activity' ? 'student_activity_reports' : 'student_contest_reports'
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const current = await transaction.request()
        .input('id', sql.Int, id)
        .query<{ is_hidden: boolean }>(`
          SELECT is_hidden FROM ${postTable} WITH (UPDLOCK, ROWLOCK) WHERE id = @id
        `)
      const post = current.recordset[0]
      if (!post) throw new ApiError('Post not found.', 404)
      if (post.is_hidden) throw new ApiError('This post has already been removed.', 409)

      await transaction.request()
        .input('id', sql.Int, id)
        .query(`UPDATE ${postTable} SET is_hidden = 1 WHERE id = @id`)
      await transaction.request()
        .input('postId', sql.Int, id)
        .input('note', sql.NVarChar(1000), note)
        .input('reviewerId', sql.Int, user.id)
        .query(`
          UPDATE ${reportTable}
          SET status = 'Resolved', decision = 'Removed', review_note = @note,
              reviewed_by_user_id = @reviewerId, reviewed_at = GETUTCDATE()
          WHERE post_id = @postId AND status = 'Pending'
        `)
      await transaction.request()
        .input('actorUserId', sql.Int, user.id)
        .input('action', sql.VarChar(200), 'Removed student post from admin review')
        .input('targetId', sql.VarChar(80), `${contentType}-${id}`)
        .input('details', sql.NVarChar(sql.MAX), JSON.stringify({ note }))
        .query(`
          INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, details, created_at)
          VALUES (@actorUserId, 'admin', @action, 'Moderation', @targetId, @details, GETUTCDATE())
        `)

      await transaction.commit()
      return NextResponse.json({ id: `${contentType}-${id}`, hidden: true })
    } catch (error) {
      await transaction.rollback()
      throw error
    }
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Add a removal note of at least 5 characters.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin student post removal failed')
  }
}
