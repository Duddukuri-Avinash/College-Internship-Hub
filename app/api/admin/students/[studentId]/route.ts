import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const profileSchema = z.object({
  name: z.string().trim().min(3).max(200),
  roll: z.string().trim().min(1).max(30).transform((value) => value.toUpperCase()),
  branch: z.string().trim().min(1).max(20),
  year: z.number().int().min(1).max(4),
  section: z.string().trim().min(1).max(10).transform((value) => value.toUpperCase()),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(30),
})

const statusSchema = z.object({ status: z.enum(['Active', 'Inactive']) })

async function requireAdmin(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
}

function isUniqueConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'number' in error && [2601, 2627].includes(Number(error.number))
}

async function findStudentId(rawId: string) {
  const studentId = Number(rawId)
  if (!Number.isSafeInteger(studentId) || studentId < 1) throw new ApiError('Student record not found.', 404)
  return studentId
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ studentId: string }> },
) {
  try {
    await requireAdmin(request)
    const { studentId: rawId } = await context.params
    const studentId = await findStudentId(rawId)
    const input = profileSchema.parse(await readJson(request))
    const nameParts = input.name.split(/\s+/)
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const department = await transaction.request()
        .input('code', sql.VarChar(20), input.branch)
        .input('studentId', sql.Int, studentId)
        .query<{ id: number }>(`
          SELECT id FROM departments
          WHERE code = @code
            AND (is_active = 1 OR id = (SELECT department_id FROM students WHERE id = @studentId))
        `)
      if (!department.recordset[0]) throw new ApiError('Select an active college branch.', 422)

      const result = await transaction.request()
        .input('studentId', sql.Int, studentId)
        .input('roll', sql.VarChar(30), input.roll)
        .input('departmentId', sql.Int, department.recordset[0].id)
        .input('branch', sql.VarChar(120), input.branch)
        .input('year', sql.Int, input.year)
        .input('section', sql.VarChar(10), input.section)
        .input('phone', sql.VarChar(30), input.phone)
        .input('email', sql.VarChar(255), input.email)
        .input('firstName', sql.VarChar(100), nameParts[0])
        .input('lastName', sql.VarChar(100), nameParts.slice(1).join(' '))
        .query(`
          UPDATE s
          SET roll_number = @roll, department_id = @departmentId, branch = @branch,
              year = @year, section = @section, phone = @phone, updated_at = GETUTCDATE()
          FROM students s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.id = @studentId;
          UPDATE u
          SET first_name = @firstName, last_name = @lastName, email = @email, updated_at = GETUTCDATE()
          FROM users u
          INNER JOIN students s ON s.user_id = u.id
          WHERE s.id = @studentId;
        `)
      if (!result.rowsAffected.some((count) => count > 0)) throw new ApiError('Student record not found.', 404)
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      if (isUniqueConflict(error)) throw new ApiError('That roll number or email is already in use.', 409)
      throw error
    }

    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Check the student details and try again.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin student update failed')
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ studentId: string }> },
) {
  try {
    await requireAdmin(request)
    const { studentId: rawId } = await context.params
    const studentId = await findStudentId(rawId)
    const { status } = statusSchema.parse(await readJson(request))
    const isActive = status === 'Active'
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      const result = await transaction.request()
        .input('studentId', sql.Int, studentId)
        .input('isActive', sql.Bit, isActive)
        .query(`
          UPDATE s SET is_active = @isActive, updated_at = GETUTCDATE()
          OUTPUT INSERTED.id
          FROM students s
          WHERE s.id = @studentId;
        `)
      if (!result.recordset.length) throw new ApiError('Student record not found.', 404)
      await transaction.request()
        .input('studentId', sql.Int, studentId)
        .input('isActive', sql.Bit, isActive)
        .query(`
          UPDATE u SET is_active = @isActive, updated_at = GETUTCDATE()
          FROM users u
          INNER JOIN students s ON s.user_id = u.id
          WHERE s.id = @studentId;
        `)
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid student status.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin student status update failed')
  }
}
