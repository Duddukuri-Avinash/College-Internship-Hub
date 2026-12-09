import { randomUUID } from 'node:crypto'

import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { apiErrorResponse, ApiError } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'
import { FACULTY_GROUP_SCOPE_SQL } from '@/lib/faculty-groups'

const reminderSchema = z.object({
  studentIds: z.array(z.coerce.number().int().positive()).min(1).max(100),
})

export async function POST(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'faculty' || user.faculty_id === null) {
      throw new ApiError('Faculty access required.', 403)
    }
    if (user.department_id === null || !user.department_code) {
      throw new ApiError('Your faculty department is not configured.', 422)
    }

    const input = reminderSchema.parse(await request.json())
    const pool = await getPool()
    const requestStudent = pool.request()
    input.studentIds.forEach((id, index) => {
      requestStudent.input(`studentId${index}`, sql.Int, id)
    })
    const placeholders = input.studentIds.map((_, index) => `@studentId${index}`).join(', ')

    const recipients = await requestStudent
      .input('departmentId', sql.Int, user.department_id)
      .input('departmentCode', sql.VarChar(20), user.department_code)
      .input('facultyId', sql.Int, user.faculty_id)
      .query<{ id: number }>(`
        SELECT DISTINCT u.id
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        WHERE u.is_active = 1
          AND s.is_active = 1
          AND s.id IN (${placeholders})
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `)
    const userIds = recipients.recordset.map((recipient) => recipient.id)
    if (!userIds.length) {
      throw new ApiError('No eligible students were found for these reminders.', 422)
    }

    const delivery = await notify({
      userIds,
      type: 'internship_reminder',
      category: 'internships',
      title: 'Internship reminder',
      message: 'You have not started or secured an internship yet. Browse college opportunities on InternHub and apply, or submit a self-found internship for faculty verification before the semester deadline.',
      link: '/notifications',
      dedupeKey: `faculty-internship-reminder:${randomUUID()}`,
      sendEmail: true,
      emailSubject: 'Reminder: secure your internship',
    })

    return NextResponse.json({
      status: 'sent',
      recipients: userIds.length,
      inAppSaved: delivery.inAppSaved,
      emailsSent: delivery.emailsSent,
      emailsFailed: delivery.emailsFailed,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid student reminder request.' }, { status: 400 })
    }
    return apiErrorResponse(error, 'Faculty internship reminder failed')
  }
}
