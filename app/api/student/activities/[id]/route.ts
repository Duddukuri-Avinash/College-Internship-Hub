import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { notifyActivityInterestMatches } from '@/lib/server/activity-notifications'
import { readStudentActivityPayload, validateStudentActivityContactSelection } from '@/lib/server/student-activities'
import type { StudentActivityCategory } from '@/lib/student-activities'

async function requireStudent(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Student access required.', 403)
  }
  return user.student_id
}

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Activity not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Activity not found.', 404)
  return id
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const studentId = await requireStudent(request)
    const id = parseId((await context.params).id)
    const { input, poster } = await readStudentActivityPayload(request)
    await validateStudentActivityContactSelection(studentId, input.shareContactPhone, input.shareContactEmail)
    const pool = await getPool()
    const currentResult = await pool.request()
      .input('id', sql.Int, id)
      .input('studentId', sql.Int, studentId)
      .query<{
        category: StudentActivityCategory
        activity_name: string
        title: string
        post_type: 'scheduled' | 'casual'
        description: string
        starts_at: Date
        venue: string
        registration_url: string | null
      }>(`
        SELECT category, activity_name, title, post_type, description, starts_at, venue, registration_url
        FROM student_activity_posts
        WHERE id = @id AND created_by_student_id = @studentId
      `)
    const current = currentResult.recordset[0]
    if (!current) throw new ApiError('Activity not found.', 404)

    const result = await pool.request()
      .input('id', sql.Int, id)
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
      .input('replacePoster', sql.Bit, poster !== null)
      .input('posterImage', sql.VarBinary(sql.MAX), poster?.data ?? null)
      .input('posterMimeType', sql.VarChar(30), poster?.mimeType ?? null)
      .query(`
        UPDATE student_activity_posts
        SET category = @category, activity_name = @activityName, title = @title,
            post_type = @postType, description = @description, starts_at = @startsAt,
            venue = @venue, registration_url = @registrationUrl,
            share_contact_phone = @shareContactPhone,
            share_contact_email = @shareContactEmail,
            poster_image = CASE WHEN @replacePoster = 1 THEN @posterImage ELSE poster_image END,
            poster_mime_type = CASE WHEN @replacePoster = 1 THEN @posterMimeType ELSE poster_mime_type END
        WHERE id = @id AND created_by_student_id = @studentId
      `)
    if (result.rowsAffected[0] !== 1) throw new ApiError('Activity not found.', 404)
    const importantDetailsChanged = current.category !== input.category
      || current.activity_name.trim().toLocaleLowerCase() !== input.activityName.toLocaleLowerCase()
      || current.title !== input.title
      || current.post_type !== input.postType
      || current.description !== input.description
      || current.starts_at.getTime() !== new Date(input.startsAt).getTime()
      || current.venue !== input.venue
      || current.registration_url !== input.registrationUrl
    let notificationError = false
    if (importantDetailsChanged) {
      try {
        await notifyActivityInterestMatches({
          postId: id,
          creatorStudentId: studentId,
          category: input.category,
          activityName: input.activityName,
          title: input.title,
          startsAt: new Date(input.startsAt),
          venue: input.venue,
          updated: true,
          alsoMatch: { category: current.category, activityName: current.activity_name },
        })
      } catch (error) {
        notificationError = true
        console.error(`Activity ${id} was updated, but matching students could not be notified:`, error)
      }
    }
    return NextResponse.json({ id: String(id), notificationError })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity update failed')
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const studentId = await requireStudent(request)
    const id = parseId((await context.params).id)
    const result = await (await getPool()).request()
      .input('id', sql.Int, id)
      .input('studentId', sql.Int, studentId)
      .query(`
        DELETE FROM student_activity_posts
        WHERE id = @id AND created_by_student_id = @studentId
      `)
    if (result.rowsAffected[0] !== 1) throw new ApiError('Activity not found.', 404)
    return NextResponse.json({ id: String(id) })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity deletion failed')
  }
}
