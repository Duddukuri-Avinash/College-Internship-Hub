import { NextResponse, type NextRequest } from 'next/server'

import { detectHackathonImageMimeType } from '@/lib/hackathon-image'
import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'

type HackathonImageRow = {
  background_image: Buffer | null
  created_by_faculty_id: number
  publication_status: string
  is_visible: boolean
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await authenticate(request)
    const { id: rawId } = await context.params
    if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Hackathon not found.', 404)
    const id = Number(rawId)
    if (!Number.isSafeInteger(id)) throw new ApiError('Hackathon not found.', 404)

    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .query<HackathonImageRow>(`
        SELECT background_image, created_by_faculty_id, publication_status,
               CASE
                 WHEN event_date >= DATEADD(day, -10, CONVERT(date, GETUTCDATE()))
                 THEN CAST(1 AS bit)
                 ELSE CAST(0 AS bit)
               END AS is_visible
        FROM hackathons
        WHERE id = @id
      `)
    const hackathon = result.recordset[0]
    if (!hackathon) throw new ApiError('Hackathon not found.', 404)

    if (user.role === 'student') {
      if (
        user.student_id === null
        || hackathon.publication_status !== 'Published'
        || !hackathon.is_visible
      ) {
        throw new ApiError('Hackathon image not found.', 404)
      }
    } else if (user.role === 'faculty') {
      if (
        user.faculty_id === null
        || !user.faculty_verified
        || hackathon.created_by_faculty_id !== user.faculty_id
      ) {
        throw new ApiError('Hackathon image access denied.', 403)
      }
    } else {
      throw new ApiError('Hackathon image access denied.', 403)
    }

    if (!hackathon.background_image) throw new ApiError('Hackathon image not found.', 404)
    const mimeType = detectHackathonImageMimeType(hackathon.background_image)
    if (!mimeType) throw new Error('Stored hackathon image has an invalid image signature.')

    return new NextResponse(hackathon.background_image, {
      headers: {
        'Cache-Control': 'private, max-age=3600',
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return apiErrorResponse(error, 'Hackathon image request failed')
  }
}
