import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { requirePermission } from '@/lib/server/permissions'

const attendanceSchema = z.object({
  studentIds: z.array(z.number().int().positive()).max(5000)
    .refine((ids) => new Set(ids).size === ids.length, 'Student IDs must be unique.'),
  externalAttendees: z.array(z.object({
    fullName: z.string().trim().min(1).max(200),
    collegeName: z.string().trim().min(1).max(300),
    department: z.string().trim().max(200).default(''),
    year: z.string().trim().max(50).default(''),
    teamName: z.string().trim().max(200).default(''),
  })).max(5000).optional(),
})

const rollNumberLookupSchema = z.object({
  rollNumbers: z.array(z.string().trim().min(1).max(30)).min(1).max(5000),
})

async function requireOrganizer(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'faculty' || user.faculty_id === null || !user.faculty_verified) {
    throw new ApiError('Verified faculty access required.', 403)
  }
  await requirePermission(user.role, 'post')
  return { id: user.id, facultyId: user.faculty_id }
}

function parseId(rawId: string): number {
  if (!/^[1-9]\d*$/.test(rawId)) throw new ApiError('Hackathon not found.', 404)
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) throw new ApiError('Hackathon not found.', 404)
  return id
}

async function requireOwnedPublishedHackathon(id: number, facultyId: number, allowPreview = false) {
  const result = await (await getPool()).request()
    .input('id', sql.Int, id)
    .input('facultyId', sql.Int, facultyId)
    .query<{ event_started: boolean }>(`
      SELECT CAST(CASE WHEN event_date <= CONVERT(date, GETUTCDATE()) THEN 1 ELSE 0 END AS bit) AS event_started
      FROM hackathons
      WHERE id = @id AND created_by_faculty_id = @facultyId AND publication_status = 'Published'
    `)
  const hackathon = result.recordset[0]
  if (!hackathon) throw new ApiError('Published hackathon not found.', 404)
  if (!allowPreview && !hackathon.event_started) {
    throw new ApiError('Attendance can be recorded after the hackathon starts.', 409)
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedPublishedHackathon(id, user.facultyId, true)
    const pool = await getPool()
    const [studentsResult, externalAttendeesResult] = await Promise.all([
      pool.request()
        .input('hackathonId', sql.Int, id)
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
          INNER JOIN hackathon_attendance a ON a.student_id = s.id
          WHERE a.hackathon_id = @hackathonId
          ORDER BY u.first_name, u.last_name, s.roll_number
        `),
      pool.request()
        .input('hackathonId', sql.Int, id)
        .query<{
          full_name: string
          college_name: string
          department: string | null
          year_of_study: string | null
          team_name: string | null
        }>(`
          SELECT full_name, college_name, department, year_of_study, team_name
          FROM hackathon_external_attendance
          WHERE hackathon_id = @hackathonId
          ORDER BY college_name, full_name
        `),
    ])
    return NextResponse.json({
      students: studentsResult.recordset.map((student) => ({
        id: student.id,
        name: `${student.first_name} ${student.last_name}`.trim(),
        rollNumber: student.roll_number,
        branch: student.branch,
        section: student.section,
        attended: student.attended,
      })),
      externalAttendees: externalAttendeesResult.recordset.map((attendee) => ({
        fullName: attendee.full_name,
        collegeName: attendee.college_name,
        department: attendee.department ?? '',
        year: attendee.year_of_study ?? '',
        teamName: attendee.team_name ?? '',
      })),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Hackathon attendance request failed')
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedPublishedHackathon(id, user.facultyId)
    const input = rollNumberLookupSchema.parse(await readJson(request))
    const normalizedRollNumbers = [...new Set(input.rollNumbers.map((value) => value.trim().toUpperCase()))]
    const result = await (await getPool()).request()
      .input('hackathonId', sql.Int, id)
      .input('rollNumbers', sql.NVarChar(sql.MAX), JSON.stringify(normalizedRollNumbers))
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
        LEFT JOIN hackathon_attendance a ON a.hackathon_id = @hackathonId AND a.student_id = s.id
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
      unknownRollNumbers: normalizedRollNumbers.filter((rollNumber) => !matchedRollNumbers.has(rollNumber)),
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Provide up to 5,000 valid roll numbers (30 characters or fewer).' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Hackathon roll number lookup failed')
  }
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireOrganizer(request)
    const id = parseId((await context.params).id)
    await requireOwnedPublishedHackathon(id, user.facultyId)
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
        .input('hackathonId', sql.Int, id)
        .query('DELETE FROM hackathon_attendance WHERE hackathon_id = @hackathonId')
      for (const studentId of input.studentIds) {
        await transaction.request()
          .input('hackathonId', sql.Int, id)
          .input('studentId', sql.Int, studentId)
          .input('userId', sql.Int, user.id)
          .query(`
            INSERT INTO hackathon_attendance (hackathon_id, student_id, marked_by_user_id, created_at)
            VALUES (@hackathonId, @studentId, @userId, GETUTCDATE())
          `)
      }
      if (input.externalAttendees !== undefined) {
        await transaction.request()
          .input('hackathonId', sql.Int, id)
          .query('DELETE FROM hackathon_external_attendance WHERE hackathon_id = @hackathonId')
        if (input.externalAttendees.length) {
          await transaction.request()
            .input('hackathonId', sql.Int, id)
            .input('userId', sql.Int, user.id)
            .input('externalAttendees', sql.NVarChar(sql.MAX), JSON.stringify(input.externalAttendees))
            .query(`
              INSERT INTO hackathon_external_attendance (
                hackathon_id, full_name, college_name, department, year_of_study,
                team_name, marked_by_user_id, created_at
              )
              SELECT @hackathonId, attendee.full_name, attendee.college_name,
                     NULLIF(attendee.department, ''), NULLIF(attendee.year_of_study, ''),
                     NULLIF(attendee.team_name, ''), @userId, GETUTCDATE()
              FROM OPENJSON(@externalAttendees)
              WITH (
                full_name NVARCHAR(200) '$.fullName',
                college_name NVARCHAR(300) '$.collegeName',
                department NVARCHAR(200) '$.department',
                year_of_study NVARCHAR(50) '$.year',
                team_name NVARCHAR(200) '$.teamName'
              ) AS attendee
            `)
        }
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    const totals = await pool.request()
      .input('hackathonId', sql.Int, id)
      .query<{ attended_count: number }>(`
        SELECT
          (SELECT COUNT(*) FROM hackathon_attendance WHERE hackathon_id = @hackathonId)
          + (SELECT COUNT(*) FROM hackathon_external_attendance WHERE hackathon_id = @hackathonId)
          AS attended_count
      `)
    return NextResponse.json({ attendedCount: totals.recordset[0]?.attended_count ?? 0 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the student and outside-college attendance details.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Hackathon attendance update failed')
  }
}
