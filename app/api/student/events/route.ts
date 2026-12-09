import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { branchName } from '@/lib/branches'
import { getAcademicOptions } from '@/lib/server/academic-options'
import {
  detectStudentEventPosterMimeType,
  MAX_STUDENT_EVENT_POSTER_SIZE_BYTES,
  normalizeRegistrationUrl,
  areStudentEventBranchesAllowed,
  studentEventPostSchema,
  type StudentEventPostKind,
} from '@/lib/student-event-posts'
import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'
import { hasPermission, requirePermission } from '@/lib/server/permissions'
import { scanPosterQrCode } from '@/lib/server/poster-qr'

type EventPostRow = {
  id: number
  type: StudentEventPostKind
  title: string
  registration_url: string | null
  other_colleges_can_participate: boolean
  created_at: Date
  has_poster: boolean
}

async function requireStudent(request: NextRequest) {
  const user = await authenticate(request)
  const studentId = user.student_id
  if (user.role !== 'student' || studentId === null) {
    throw new ApiError('Student access required.', 403)
  }
  return { user, studentId }
}

async function readPostPayload(request: NextRequest) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data')) {
    throw new ApiError('Upload a poster with the event details.', 400)
  }

  const formData = await request.formData()
  const rawPost = formData.get('post')
  if (typeof rawPost !== 'string') throw new ApiError('Event details are required.', 400)

  let body: unknown
  try {
    body = JSON.parse(rawPost)
  } catch {
    throw new ApiError('Event details are invalid.', 400)
  }

  const poster = formData.get('poster')
  if (!(poster instanceof File)) throw new ApiError('Choose a poster image.', 422)
  if (poster.size > MAX_STUDENT_EVENT_POSTER_SIZE_BYTES) {
    throw new ApiError('The poster must be 5 MB or smaller.', 413)
  }
  const data = Buffer.from(await poster.arrayBuffer())
  const mimeType = detectStudentEventPosterMimeType(data)
  if (!mimeType) throw new ApiError('Upload a valid PNG, JPEG, or WebP poster image.', 422)
  return { body, data, mimeType }
}

export async function GET(request: NextRequest) {
  try {
    const { user } = await requireStudent(request)
    const pool = await getPool()
    const [posts, branches, canPost] = await Promise.all([
      pool.request().query<EventPostRow>(`
        SELECT id, type, title, registration_url, other_colleges_can_participate, created_at,
               CASE WHEN poster_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_poster
        FROM student_event_posts
        ORDER BY created_at DESC, id DESC
      `),
      pool.request().query<{ post_id: number; branch_code: string }>(`
        SELECT post_id, branch_code
        FROM student_event_post_branches
        ORDER BY branch_code
      `),
      hasPermission(user.role, 'post_events'),
    ])
    const branchesByPost = new Map<number, string[]>()
    for (const row of branches.recordset) {
      const current = branchesByPost.get(row.post_id) ?? []
      current.push(row.branch_code)
      branchesByPost.set(row.post_id, current)
    }

    return NextResponse.json({
      canPost,
      posts: posts.recordset.map((post) => ({
        id: String(post.id),
        type: post.type,
        title: post.title,
        registrationUrl: normalizeRegistrationUrl(post.registration_url),
        posterUrl: post.has_poster ? `/api/student/events/${post.id}/poster` : null,
        branchCodes: branchesByPost.get(post.id) ?? [],
        otherCollegesCanParticipate: post.other_colleges_can_participate,
        createdAt: post.created_at.toISOString(),
      })),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Student event posts request failed')
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, studentId } = await requireStudent(request)
    await requirePermission(user.role, 'post_events')
    const payload = await readPostPayload(request)
    const input = studentEventPostSchema.parse(payload.body)
    const academicOptions = await getAcademicOptions()
    const activeBranches = academicOptions.branches.map(({ code }) => code)
    if (!areStudentEventBranchesAllowed(input.branchCodes, activeBranches)) {
      throw new ApiError('Select active college branches.', 422)
    }
    let registrationUrl = normalizeRegistrationUrl(input.registrationUrl)
    try {
      registrationUrl = normalizeRegistrationUrl(await scanPosterQrCode(payload.data)) ?? registrationUrl
    } catch (error) {
      console.error('Student event poster QR scan failed:', error)
      if (!registrationUrl) {
        throw new ApiError('Could not read the poster QR code. Add a registration URL or upload a different poster.', 422)
      }
    }
    const pool = await getPool()

    const recipients = await pool.request()
      .input('branchCodes', sql.NVarChar(sql.MAX), JSON.stringify(input.branchCodes))
      .query<{ user_id: number }>(`
        SELECT DISTINCT u.id AS user_id
        FROM users u
        INNER JOIN students s ON s.user_id = u.id
        LEFT JOIN departments d ON d.id = s.department_id
        WHERE u.is_active = 1 AND s.is_active = 1
          AND (
            s.branch IN (SELECT value FROM OPENJSON(@branchCodes))
            OR d.code IN (SELECT value FROM OPENJSON(@branchCodes))
          )
      `)

    const transaction = new sql.Transaction(pool)
    await transaction.begin()

    let postId: number
    try {
      const post = await transaction.request()
        .input('studentId', sql.Int, studentId)
        .input('type', sql.VarChar(20), input.type)
        .input('title', sql.NVarChar(200), input.title)
        .input('registrationUrl', sql.NVarChar(2048), registrationUrl)
        .input('posterImage', sql.VarBinary(sql.MAX), payload.data)
        .input('posterMimeType', sql.VarChar(30), payload.mimeType)
        .input('otherCollegesCanParticipate', sql.Bit, input.otherCollegesCanParticipate)
        .query<{ id: number }>(`
          INSERT INTO student_event_posts (
            created_by_student_id, type, title, registration_url, poster_image, poster_mime_type,
            other_colleges_can_participate, created_at
          )
          OUTPUT INSERTED.id
          VALUES (
            @studentId, @type, @title, @registrationUrl, @posterImage, @posterMimeType,
            @otherCollegesCanParticipate, GETUTCDATE()
          )
        `)
      postId = post.recordset[0]?.id
      if (!postId) throw new Error('The student event post was not saved.')

      for (const branchCode of input.branchCodes) {
        await transaction.request()
          .input('postId', sql.Int, postId)
          .input('branchCode', sql.VarChar(20), branchCode)
          .query(`
            INSERT INTO student_event_post_branches (post_id, branch_code)
            VALUES (@postId, @branchCode)
          `)
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }

    const userIds = recipients.recordset.map(({ user_id }) => user_id)
    const branchNames = new Map(academicOptions.branches.map(({ code, name }) => [code, name]))
    const displayBranches = input.branchCodes.map((code) => branchNames.get(code) ?? branchName(code)).join(', ')
    const kind = input.type === 'contest' ? 'contest' : 'event'
    for (let index = 0; index < userIds.length; index += 500) {
      await notify({
        userIds: userIds.slice(index, index + 500),
        type: kind,
        category: 'announcements',
        title: `New ${kind}: ${input.title}`,
        message: `A new ${kind} is open to ${displayBranches}.${input.otherCollegesCanParticipate ? ' Students from other colleges can also participate.' : ''}`,
        link: `/student-events?type=${input.type}`,
        metadata: { postId, type: input.type },
        dedupeKey: `student-event-post-${postId}`,
      })
    }

    return NextResponse.json({ id: String(postId), registrationUrl }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the title, branches, and registration URL.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Student event post creation failed')
  }
}
