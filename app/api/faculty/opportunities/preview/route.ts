import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import {
  MAX_POSTER_UPLOAD_BYTES,
  previewInternshipFile,
  previewInternshipLink,
} from '@/lib/server/internship-link-preview'

export const runtime = 'nodejs'

const previewRequestSchema = z.object({
  url: z.string().trim().min(1).max(500).url(),
})

export async function POST(request: NextRequest) {
  try {
    const user = await authenticate(request)
    const verifiedFaculty = user.role === 'faculty' && user.faculty_id !== null && user.faculty_verified
    const student = user.role === 'student' && user.student_id !== null
    if (!verifiedFaculty && !student) {
      throw new ApiError('Student or verified faculty access required.', 403)
    }

    try {
      const requestContentType = request.headers.get('content-type')?.toLowerCase() ?? ''
      let result: Awaited<ReturnType<typeof previewInternshipLink>>
      if (requestContentType.startsWith('multipart/form-data')) {
        const contentLength = Number(request.headers.get('content-length'))
        if (Number.isFinite(contentLength) && contentLength > MAX_POSTER_UPLOAD_BYTES + 100_000) {
          throw new ApiError('The poster upload is too large. Choose a file no larger than 5 MB.', 413)
        }
        const formData = await request.formData()
        const poster = formData.get('poster')
        if (!(poster instanceof File)) {
          throw new ApiError('Choose an image or PDF poster to upload.', 422)
        }
        if (poster.size > MAX_POSTER_UPLOAD_BYTES) {
          throw new ApiError('The poster upload is too large. Choose a file no larger than 5 MB.', 413)
        }
        result = await previewInternshipFile(Buffer.from(await poster.arrayBuffer()), poster.type)
      } else {
        const { url } = previewRequestSchema.parse(await readJson(request))
        result = await previewInternshipLink(url)
      }
      return NextResponse.json(result)
    } catch (error) {
      if (error instanceof z.ZodError) throw error
      if (error instanceof ApiError) return apiErrorResponse(error, 'Internship link preview failed')
      console.error('Internship link preview failed:', error)
      return NextResponse.json(
        { error: 'Could not read this internship page. You can enter the details manually.' },
        { status: 422 },
      )
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Enter a valid HTTP or HTTPS internship link.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty internship link preview request failed')
  }
}
