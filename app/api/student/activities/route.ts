import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { notifyActivityInterestMatches } from '@/lib/server/activity-notifications'
import { readStudentActivityPayload, validateStudentActivityContactSelection } from '@/lib/server/student-activities'
import { normalizeRegistrationUrl } from '@/lib/student-event-posts'

type ActivityRow = {
  id: number
  category: 'sports' | 'cultural'
  activity_name: string
  title: string
  post_type: 'scheduled' | 'casual'
  description: string
  starts_at: Date
  venue: string
  registration_url: string | null
  organizer_name: string
  organizer_phone: string | null
  contact_email: string
  share_contact_phone: boolean
  share_contact_email: boolean
  poster_url: string | null
  created_by_student_id: number
  created_at: Date
  interested_count: number
  attended_count: number
  is_interested: boolean
  is_reported: boolean
}

async function requireStudent(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Student access required.', 403)
  }
  return { user, studentId: user.student_id }
}

export async function GET(request: NextRequest) {
  try {
    const { studentId } = await requireStudent(request)
    const pool = await getPool()
    await pool.request().query(`
      DELETE FROM student_activity_posts
      WHERE post_type = 'casual'
        AND starts_at < DATEADD(month, -1, GETUTCDATE())
    `)
    const posts = await pool.request()
      .input('studentId', sql.Int, studentId)
      .query<ActivityRow>(`
        SELECT p.id, p.category, p.activity_name, p.title, p.post_type, p.description,
               p.starts_at, p.venue, p.registration_url, p.share_contact_phone, p.share_contact_email,
               LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))) AS organizer_name,
               s.phone AS organizer_phone,
               u.email AS contact_email,
               CASE WHEN p.poster_image IS NULL THEN NULL
                    ELSE CONCAT('/api/student/activities/', p.id, '/poster') END AS poster_url,
               p.created_by_student_id, p.created_at,
               (SELECT COUNT(*) FROM student_activity_interests i WHERE i.post_id = p.id) AS interested_count,
               (SELECT COUNT(*) FROM student_activity_attendance a WHERE a.post_id = p.id) AS attended_count,
               CAST(CASE WHEN EXISTS (
                 SELECT 1 FROM student_activity_interests i
                 WHERE i.post_id = p.id AND i.student_id = @studentId
               ) THEN 1 ELSE 0 END AS bit) AS is_interested,
               CAST(CASE WHEN EXISTS (
                 SELECT 1 FROM student_activity_reports r
                 WHERE r.post_id = p.id AND r.reporter_student_id = @studentId
               ) THEN 1 ELSE 0 END AS bit) AS is_reported
        FROM student_activity_posts p
        INNER JOIN students s ON s.id = p.created_by_student_id
        INNER JOIN users u ON u.id = s.user_id
        WHERE p.is_hidden = 0
          AND p.starts_at >= DATEADD(day, -10, GETUTCDATE())
        ORDER BY p.starts_at ASC, p.created_at DESC, p.id DESC
      `)

    const ownPosts = posts.recordset.filter((post) => post.created_by_student_id === studentId)
    const interestedStudents = ownPosts.length
      ? await pool.request()
        .input('studentId', sql.Int, studentId)
        .query<{ post_id: number; first_name: string; last_name: string; email: string }>(`
          SELECT i.post_id, u.first_name, u.last_name, u.email
          FROM student_activity_interests i
          INNER JOIN student_activity_posts p ON p.id = i.post_id
          INNER JOIN students s ON s.id = i.student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE p.created_by_student_id = @studentId
          ORDER BY i.created_at ASC, u.first_name, u.last_name
        `)
      : { recordset: [] }

    const interestedByPost = new Map<number, Array<{ name: string; email: string }>>()
    for (const student of interestedStudents.recordset) {
      const current = interestedByPost.get(student.post_id) ?? []
      current.push({ name: `${student.first_name} ${student.last_name}`.trim(), email: student.email })
      interestedByPost.set(student.post_id, current)
    }

    return NextResponse.json({
      posts: posts.recordset.map((post) => {
        const isCreator = post.created_by_student_id === studentId
        return {
          id: String(post.id),
          category: post.category,
          activityName: post.activity_name,
          title: post.title,
          postType: post.post_type,
          description: post.description,
          startsAt: post.starts_at.toISOString(),
          venue: post.venue,
          registrationUrl: normalizeRegistrationUrl(post.registration_url),
          organizerName: post.organizer_name,
          contactPhone: (isCreator || post.is_interested) && post.share_contact_phone ? post.organizer_phone : null,
          contactEmail: (isCreator || post.is_interested) && post.share_contact_email ? post.contact_email : null,
          shareContactPhone: isCreator && post.share_contact_phone,
          shareContactEmail: isCreator && post.share_contact_email,
          posterUrl: post.poster_url,
          createdAt: post.created_at.toISOString(),
          interestedCount: post.interested_count,
          attendedCount: post.attended_count,
          isInterested: post.is_interested,
          isReported: post.is_reported,
          isCreator,
          ...(isCreator ? { interestedStudents: interestedByPost.get(post.id) ?? [] } : {}),
        }
      }),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Student activities request failed')
  }
}

export async function POST(request: NextRequest) {
  try {
    const { studentId } = await requireStudent(request)
    const { input, poster } = await readStudentActivityPayload(request)
    await validateStudentActivityContactSelection(studentId, input.shareContactPhone, input.shareContactEmail)
    const result = await (await getPool()).request()
      .input('studentId', sql.Int, studentId)
      .input('category', sql.VarChar(20), input.category)
      .input('activityName', sql.NVarChar(80), input.activityName)
      .input('title', sql.NVarChar(180), input.title)
      .input('postType', sql.VarChar(20), input.postType)
      .input('description', sql.NVarChar(2000), input.description)
      .input('startsAt', sql.DateTime2, new Date(input.startsAt))
      .input('venue', sql.NVarChar(250), input.venue)
      .input('registrationUrl', sql.NVarChar(2048), input.registrationUrl)
      .input('shareContactPhone', sql.Bit, input.shareContactPhone)
      .input('shareContactEmail', sql.Bit, input.shareContactEmail)
      .input('posterImage', sql.VarBinary(sql.MAX), poster?.data ?? null)
      .input('posterMimeType', sql.VarChar(30), poster?.mimeType ?? null)
      .query<{ id: number }>(`
        INSERT INTO student_activity_posts (
          created_by_student_id, category, activity_name, title, post_type, description,
          starts_at, venue, registration_url, share_contact_phone, share_contact_email,
          poster_image, poster_mime_type, created_at
        )
        OUTPUT INSERTED.id
        VALUES (
          @studentId, @category, @activityName, @title, @postType, @description,
          @startsAt, @venue, @registrationUrl, @shareContactPhone, @shareContactEmail,
          @posterImage, @posterMimeType, GETUTCDATE()
        )
      `)
    const id = result.recordset[0]?.id
    if (!id) throw new Error('The student activity was not saved.')
    let notificationError = false
    try {
      await notifyActivityInterestMatches({
        postId: id,
        creatorStudentId: studentId,
        category: input.category,
        activityName: input.activityName,
        title: input.title,
        startsAt: new Date(input.startsAt),
        venue: input.venue,
      })
    } catch (error) {
      notificationError = true
      console.error(`Activity ${id} was saved, but matching students could not be notified:`, error)
    }
    return NextResponse.json({ id: String(id), notificationError }, { status: 201 })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity creation failed')
  }
}
