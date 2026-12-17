import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { detectStudentActivityPosterMimeType } from '@/lib/student-activities'
import { detectStudentEventPosterMimeType } from '@/lib/student-event-posts'

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Poster not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Poster not found.', 404)
  return id
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ contentType: string; id: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
    const { contentType: rawContentType, id: rawId } = await context.params
    if (rawContentType !== 'activity' && rawContentType !== 'event') {
      throw new ApiError('Poster not found.', 404)
    }
    const contentType = rawContentType
    const table = contentType === 'activity' ? 'student_activity_posts' : 'student_contest_posts'
    const id = parseId(rawId)
    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .query<{ poster_image: Buffer | null }>(`
        SELECT poster_image FROM ${table} WHERE id = @id
      `)
    const poster = result.recordset[0]?.poster_image
    if (!poster) throw new ApiError('Poster not found.', 404)
    const mimeType = contentType === 'activity'
      ? detectStudentActivityPosterMimeType(poster)
      : detectStudentEventPosterMimeType(poster)
    if (!mimeType) throw new Error('Stored student post poster has an invalid image signature.')

    return new NextResponse(poster, {
      headers: {
        'Cache-Control': 'private, max-age=60',
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return apiErrorResponse(error, 'Admin student post poster request failed')
  }
}
