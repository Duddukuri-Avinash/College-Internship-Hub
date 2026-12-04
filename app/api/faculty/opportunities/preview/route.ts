import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { previewInternshipLink } from '@/lib/server/internship-link-preview'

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

    const { url } = previewRequestSchema.parse(await readJson(request))
    try {
      const preview = await previewInternshipLink(url)
      return NextResponse.json({ preview })
    } catch (error) {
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
