import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { studentAttendanceLookupSchema } from '@/lib/student-event-posts'

const attendanceSchema = z.object({
  studentIds: z.array(z.number().int().positive()).max(5000)
    .refine((ids) => new Set(ids).size === ids.length, 'Student IDs must be unique.'),
})

async function requireOrganizer(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Student organizer access required.', 403)
  }
  return { id: user.id, studentId: user.student_id }
}

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Activity not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Activity not found.', 404)
  return id
}

async function requireOwnedScheduledActivity(id: number, studentId: number) {
  const result = await (await getPool()).request()
    .input('id', sql.Int, id)
    .input('studentId', sql.Int, studentId)
    .query<{ starts_at: Date }>(`
      SELECT starts_at
      FROM student_activity_posts
      WHERE id = @id AND created_by_student_id = @studentId AND post_type = 'scheduled'
    `)
  const activity = result.recordset[0]
  if (!activity) throw new ApiError('Scheduled activity not found.', 404)
  if (activity.starts_at.getTime() > Date.now()) {
    throw new ApiError('Attendance can be recorded after the scheduled activity starts.', 409)
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedScheduledActivity(id, user.studentId)
    const result = await (await getPool()).request()
      .input('postId', sql.Int, id)
      .query<{
        id: number
        first_name: string
        last_name: string
        roll_number: string
        branch: string
        section: string | null
        attended: boolean
      }>(`
        SELECT s.id, u.first_name, u.last_name, s.roll_number, s.branch, s.section,
               CAST(1 AS bit) AS attended
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        INNER JOIN student_activity_attendance a ON a.post_id = @postId AND a.student_id = s.id
        WHERE s.is_active = 1 AND u.is_active = 1
        ORDER BY u.first_name, u.last_name, s.roll_number
      `)
    return NextResponse.json({
      students: result.recordset.map((student) => ({
        id: student.id,
        name: `${student.first_name} ${student.last_name}`.trim(),
        rollNumber: student.roll_number,
        branch: student.branch,
        section: student.section,
        attended: student.attended,
      })),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Student activity attendance request failed')
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedScheduledActivity(id, user.studentId)
    const input = studentAttendanceLookupSchema.parse(await readJson(request))
    const rollNumbers = input.rollNumbers.map((value) => value.trim())
    const result = await (await getPool()).request()
      .input('postId', sql.Int, id)
      .input('rollNumbers', sql.NVarChar(sql.MAX), JSON.stringify(rollNumbers))
      .query<{
        id: number
        first_name: string
        last_name: string
        roll_number: string
        branch: string
        section: string | null
        attended: boolean
      }>(`
        SELECT s.id, u.first_name, u.last_name, s.roll_number, s.branch, s.section,
               CAST(CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS bit) AS attended
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        LEFT JOIN student_activity_attendance a ON a.post_id = @postId AND a.student_id = s.id
        WHERE s.is_active = 1 AND u.is_active = 1
          AND UPPER(LTRIM(RTRIM(s.roll_number))) IN (
            SELECT UPPER(LTRIM(RTRIM(CONVERT(nvarchar(30), value))))
            FROM OPENJSON(@rollNumbers)
          )
        ORDER BY s.roll_number
      `)
    const students = result.recordset.map((student) => ({
      id: student.id,
      name: `${student.first_name} ${student.last_name}`.trim(),
      rollNumber: student.roll_number,
      branch: student.branch,
      section: student.section,
      attended: student.attended,
    }))
    const matchedRollNumbers = new Set(students.map((student) => student.rollNumber.trim().toUpperCase()))
    return NextResponse.json({
      students,
      unknownRollNumbers: rollNumbers.filter((rollNumber) => !matchedRollNumbers.has(rollNumber.toUpperCase())),
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Provide up to 5,000 unique valid student roll numbers.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Student activity attendance lookup failed')
  }
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedScheduledActivity(id, user.studentId)
    const input = attendanceSchema.parse(await readJson(request))
    const pool = await getPool()
    if (input.studentIds.length) {
      const validStudents = await pool.request()
        .input('studentIds', sql.NVarChar(sql.MAX), JSON.stringify(input.studentIds))
        .query<{ id: number }>(`
          SELECT s.id
          FROM students s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.is_active = 1 AND u.is_active = 1
            AND s.id IN (SELECT TRY_CONVERT(int, value) FROM OPENJSON(@studentIds))
        `)
      if (validStudents.recordset.length !== input.studentIds.length) {
        throw new ApiError('One or more selected students are no longer active.', 422)
      }
    }

    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      await transaction.request()
        .input('postId', sql.Int, id)
        .query('DELETE FROM student_activity_attendance WHERE post_id = @postId')
      for (const studentId of input.studentIds) {
        await transaction.request()
          .input('postId', sql.Int, id)
          .input('studentId', sql.Int, studentId)
          .input('userId', sql.Int, user.id)
          .query(`
            INSERT INTO student_activity_attendance (post_id, student_id, marked_by_user_id, created_at)
            VALUES (@postId, @studentId, @userId, GETUTCDATE())
          `)
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return NextResponse.json({ attendedCount: input.studentIds.length })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Select valid student attendance records.' }, { status: 422 })
    return apiErrorResponse(error, 'Student activity attendance update failed')
  }
}
