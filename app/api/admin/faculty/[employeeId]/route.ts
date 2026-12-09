import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getAcademicOptions } from '@/lib/server/academic-options'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const profileSchema = z.object({
  name: z.string().trim().min(3).max(200),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  department: z.string().trim().min(1).max(20),
  designation: z.string().trim().min(1).max(150),
  groups: z.array(z.object({
    branch: z.string().trim().min(2).max(20),
    year: z.number().int().min(1).max(4),
    section: z.string().trim().min(1).max(10).transform((value) => value.toUpperCase()).pipe(z.string().regex(/^[A-Z]$/)),
  })).max(104).optional(),
})
const statusSchema = z.object({ status: z.enum(['Active', 'Inactive']) })

async function requireFacultyId(request: NextRequest, rawId: string) {
  const user = await authenticate(request)
  if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
  const facultyId = Number(rawId)
  if (!Number.isSafeInteger(facultyId) || facultyId < 1) throw new ApiError('Faculty record not found.', 404)
  return facultyId
}

function isUniqueConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'number' in error && [2601, 2627].includes(Number(error.number))
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ employeeId: string }> },
) {
  try {
    const { employeeId } = await context.params
    const facultyId = await requireFacultyId(request, employeeId)
    const input = profileSchema.parse(await readJson(request))
    const academicOptions = await getAcademicOptions()
    const activeBranches = new Set(academicOptions.branches.map(({ code }) => code))
    if (input.groups?.some((group) => !activeBranches.has(group.branch))) {
      throw new ApiError('Select active college branches for assigned groups.', 422)
    }
    const [firstName, ...lastNameParts] = input.name.split(/\s+/)
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const department = await transaction.request()
        .input('code', sql.VarChar(20), input.department)
        .input('facultyId', sql.Int, facultyId)
        .query<{ id: number }>(`
          SELECT id FROM departments
          WHERE code = @code
            AND (is_active = 1 OR id = (SELECT department_id FROM faculty WHERE id = @facultyId))
        `)
      if (!department.recordset[0]) throw new ApiError('Select an active college branch.', 422)

      const result = await transaction.request()
        .input('facultyId', sql.Int, facultyId)
        .input('departmentId', sql.Int, department.recordset[0].id)
        .input('designation', sql.VarChar(150), input.designation)
        .input('firstName', sql.VarChar(100), firstName)
        .input('lastName', sql.VarChar(100), lastNameParts.join(' '))
        .input('email', sql.VarChar(255), input.email)
        .query(`
          UPDATE f
          SET department_id = @departmentId, designation = @designation
          FROM faculty f
          WHERE f.id = @facultyId;
          UPDATE u
          SET first_name = @firstName, last_name = @lastName, email = @email, updated_at = GETUTCDATE()
          FROM users u
          INNER JOIN faculty f ON f.user_id = u.id
          WHERE f.id = @facultyId;
        `)
      if (!result.rowsAffected.some((count) => count > 0)) throw new ApiError('Faculty record not found.', 404)
      if (input.groups) {
        await transaction.request()
          .input('facultyId', sql.Int, facultyId)
          .query('DELETE FROM faculty_group_assignments WHERE faculty_id = @facultyId')
        for (const group of input.groups) {
          await transaction.request()
            .input('facultyId', sql.Int, facultyId)
            .input('branchCode', sql.VarChar(20), group.branch)
            .input('year', sql.Int, group.year)
            .input('sectionName', sql.VarChar(10), group.section)
            .query(`
              INSERT INTO faculty_group_assignments (faculty_id, branch_code, year, section_name)
              VALUES (@facultyId, @branchCode, @year, @sectionName)
            `)
        }
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      if (isUniqueConflict(error)) throw new ApiError('That email address is already in use.', 409)
      throw error
    }

    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Check the faculty details and try again.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin faculty update failed')
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ employeeId: string }> },
) {
  try {
    const { employeeId } = await context.params
    const facultyId = await requireFacultyId(request, employeeId)
    const { status } = statusSchema.parse(await readJson(request))
    const isActive = status === 'Active'
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const result = await transaction.request()
        .input('facultyId', sql.Int, facultyId)
        .input('isActive', sql.Bit, isActive)
        .query(`
          UPDATE f SET is_active = @isActive
          FROM faculty f WHERE f.id = @facultyId;
          UPDATE u SET is_active = @isActive, updated_at = GETUTCDATE()
          FROM users u INNER JOIN faculty f ON f.user_id = u.id
          WHERE f.id = @facultyId;
        `)
      if (!result.rowsAffected.some((count) => count > 0)) throw new ApiError('Faculty record not found.', 404)
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid faculty status.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin faculty status update failed')
  }
}
