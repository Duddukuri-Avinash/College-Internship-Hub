import { ApiError } from './http'
import {
  detectStudentActivityPosterMimeType,
  MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES,
  studentActivityPostSchema,
  type StudentActivityPostInput,
} from '../student-activities'

export async function readStudentActivityPayload(request: Request): Promise<{
  input: StudentActivityPostInput
  poster: { data: Buffer; mimeType: string } | null
}> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data')) {
    throw new ApiError('Activity details must be submitted as a form.', 400)
  }

  const formData = await request.formData()
  const rawPost = formData.get('post')
  if (typeof rawPost !== 'string') throw new ApiError('Activity details are required.', 400)

  let body: unknown
  try {
    body = JSON.parse(rawPost)
  } catch {
    throw new ApiError('Activity details are invalid.', 400)
  }

  const parsed = studentActivityPostSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Check the activity, title, date, and venue.', 422)

  const file = formData.get('poster')
  if (file === null) return { input: parsed.data, poster: null }
  if (!(file instanceof File)) throw new ApiError('Choose a valid poster image.', 422)
  if (file.size > MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES) {
    throw new ApiError('The poster must be 5 MB or smaller.', 413)
  }

  const data = Buffer.from(await file.arrayBuffer())
  const mimeType = detectStudentActivityPosterMimeType(data)
  if (!mimeType) throw new ApiError('Upload a valid PNG, JPEG, or WebP poster image.', 422)
  return { input: parsed.data, poster: { data, mimeType } }
}
