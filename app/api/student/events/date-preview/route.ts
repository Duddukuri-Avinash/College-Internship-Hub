import { NextResponse, type NextRequest } from 'next/server'

import { detectStudentEventPosterMimeType, MAX_STUDENT_EVENT_POSTER_SIZE_BYTES, extractEventDateFromPosterText } from '@/lib/student-event-posts'
import { authenticate } from '@/lib/server/auth'
import { imageTextFromBuffer } from '@/lib/server/internship-link-preview'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { requirePermission } from '@/lib/server/permissions'

export async function POST(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'student' || user.student_id === null) {
      throw new ApiError('Student access required.', 403)
    }
    await requirePermission(user.role, 'post_events')
    const formData = await request.formData()
    const poster = formData.get('poster')
    if (!(poster instanceof File)) throw new ApiError('Choose a contest poster.', 422)
    if (poster.size > MAX_STUDENT_EVENT_POSTER_SIZE_BYTES) {
      throw new ApiError('The poster must be 5 MB or smaller.', 413)
    }
    const data = Buffer.from(await poster.arrayBuffer())
    if (!detectStudentEventPosterMimeType(data)) {
      throw new ApiError('Upload a valid PNG, JPEG, or WebP poster image.', 422)
    }
    const result = await imageTextFromBuffer(data)
    const eventDate = extractEventDateFromPosterText(result.text)
    return NextResponse.json({
      eventDate,
      warning: eventDate
        ? null
        : 'Could not identify one unambiguous event date on the poster. Enter the date manually.',
    })
  } catch (error) {
    return apiErrorResponse(error, 'Contest poster date extraction failed')
  }
}
