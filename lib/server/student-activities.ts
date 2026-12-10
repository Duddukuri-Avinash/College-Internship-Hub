import { ApiError } from './http'
import { getPool, sql } from './db'
import { normalizeStudentActivityPoster } from './student-activity-images'
import {
  MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES,
  studentActivityPostSchema,
  type StudentActivityPostInput,
} from '../student-activities'

export async function validateStudentActivityContactSelection(
  studentId: number,
  shareContactPhone: boolean,
  shareContactEmail: boolean,
) {
  if (!shareContactPhone && !shareContactEmail) return
  const result = await (await getPool()).request()
    .input('studentId', sql.Int, studentId)
    .query<{ phone: string | null; email: string | null }>(`
      SELECT s.phone, u.email
      FROM students s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.id = @studentId
    `)
  const profile = result.recordset[0]
  if (!profile) throw new ApiError('Student account details were not found.', 404)
  if (shareContactPhone && !profile.phone?.trim()) {
    throw new ApiError('Add a phone number to your profile before choosing to share it.', 422)
  }
  if (shareContactEmail && !profile.email?.trim()) {
    throw new ApiError('Your account does not have an email address to share.', 422)
  }
}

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
  const poster = await normalizeStudentActivityPoster(data)
  return { input: parsed.data, poster }
}
