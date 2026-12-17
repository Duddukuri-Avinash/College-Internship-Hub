import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'

async function requireStudent(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Student access required.', 403)
  }
  return user.student_id
}

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Activity not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Activity not found.', 404)
  return id
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const studentId = await requireStudent(request)
    const id = parseId((await context.params).id)
    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .input('studentId', sql.Int, studentId)
      .query<{ is_creator: boolean }>(`
        SELECT CAST(CASE WHEN created_by_student_id = @studentId THEN 1 ELSE 0 END AS bit) AS is_creator
        FROM student_activity_posts
        WHERE id = @id AND is_hidden = 0 AND starts_at >= DATEADD(day, -10, GETUTCDATE())
      `)
    if (!result.recordset[0]) throw new ApiError('Activity not found.', 404)
    if (result.recordset[0].is_creator) throw new ApiError('You created this activity.', 409)

    await (await getPool()).request()
      .input('id', sql.Int, id)
      .input('studentId', sql.Int, studentId)
      .query(`
        MERGE student_activity_interests WITH (HOLDLOCK) AS target
        USING (SELECT @id AS post_id, @studentId AS student_id) AS source
        ON target.post_id = source.post_id AND target.student_id = source.student_id
        WHEN NOT MATCHED THEN
          INSERT (post_id, student_id, created_at)
          VALUES (source.post_id, source.student_id, GETUTCDATE());
      `)

    return NextResponse.json({ interested: true })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity interest update failed')
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const studentId = await requireStudent(request)
    const id = parseId((await context.params).id)
    await (await getPool()).request()
      .input('id', sql.Int, id)
      .input('studentId', sql.Int, studentId)
      .query(`
        DELETE FROM student_activity_interests
        WHERE post_id = @id AND student_id = @studentId
      `)
    return NextResponse.json({ interested: false })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity interest removal failed')
  }
}
