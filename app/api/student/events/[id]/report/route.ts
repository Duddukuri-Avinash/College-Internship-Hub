import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { activityReportSchema } from '@/lib/student-activity-moderation'

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Post not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Post not found.', 404)
  return id
}

function isDuplicateReportError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('number' in error)) return false
  return error.number === 2601 || error.number === 2627
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'student' || user.student_id === null) {
      throw new ApiError('Student access required.', 403)
    }
    const id = parseId((await context.params).id)
    const input = activityReportSchema.parse(await readJson(request))
    const pool = await getPool()
    const post = await pool.request()
      .input('id', sql.Int, id)
      .query<{ created_by_student_id: number; is_hidden: boolean }>(`
        SELECT created_by_student_id, is_hidden
        FROM student_contest_posts
        WHERE id = @id
      `)
    const event = post.recordset[0]
    if (!event || event.is_hidden) throw new ApiError('Post not found.', 404)
    if (event.created_by_student_id === user.student_id) {
      throw new ApiError('You cannot report your own post.', 409)
    }

    try {
      const inserted = await pool.request()
        .input('postId', sql.Int, id)
        .input('studentId', sql.Int, user.student_id)
        .input('reason', sql.VarChar(40), input.reason)
        .input('details', sql.NVarChar(1000), input.details)
        .query(`
          INSERT INTO student_contest_reports (post_id, reporter_student_id, reason, details)
          SELECT @postId, @studentId, @reason, @details
          WHERE EXISTS (
            SELECT 1 FROM student_contest_posts
            WHERE id = @postId AND is_hidden = 0
          )
        `)
      if (inserted.rowsAffected[0] !== 1) throw new ApiError('Post not found.', 404)
    } catch (error) {
      if (isDuplicateReportError(error)) {
        throw new ApiError('You have already reported this post.', 409)
      }
      throw error
    }

    return NextResponse.json({ reported: true }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Choose a reason and add any required details.' }, { status: 422 })
    return apiErrorResponse(error, 'Student event report creation failed')
  }
}
