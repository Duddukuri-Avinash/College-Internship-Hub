import { NextResponse, type NextRequest } from 'next/server'

import { detectStudentActivityPosterMimeType } from '@/lib/student-activities'
import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'student' || user.student_id === null) {
      throw new ApiError('Student access required.', 403)
    }

    const rawId = (await context.params).id
    if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Poster not found.', 404)
    const id = Number(rawId)
    if (!Number.isSafeInteger(id)) throw new ApiError('Poster not found.', 404)

    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .query<{ poster_image: Buffer | null }>(`
        SELECT poster_image
        FROM student_activity_posts
        WHERE id = @id AND is_hidden = 0
      `)
    const poster = result.recordset[0]?.poster_image
    if (!poster) throw new ApiError('Poster not found.', 404)
    const mimeType = detectStudentActivityPosterMimeType(poster)
    if (!mimeType) throw new Error('Stored student activity poster has an invalid image signature.')

    return new NextResponse(poster, {
      headers: {
        'Cache-Control': 'private, max-age=3600',
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity poster request failed')
  }
}
