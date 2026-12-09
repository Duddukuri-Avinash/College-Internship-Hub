import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getAcademicOptions } from '@/lib/server/academic-options'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const groupSchema = z.object({
  branch: z.string().min(2).max(20),
  year: z.number().int().min(1).max(4),
  section: z.string().trim().min(1).max(10).transform((value) => value.toUpperCase()).pipe(z.string().regex(/^[A-Z]$/)),
})

const updateSchema = z.object({
  groups: z.array(groupSchema).max(104).superRefine((groups, context) => {
    const keys = new Set<string>()
    for (const [index, group] of groups.entries()) {
      const key = `${group.branch}:${group.year}:${group.section}`
      if (keys.has(key)) {
        context.addIssue({ code: 'custom', path: [index], message: 'A group may only be assigned once.' })
      }
      keys.add(key)
    }
  }),
})

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ employeeId: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const { employeeId: rawFacultyId } = await context.params
    const facultyId = Number(rawFacultyId)
    if (!Number.isSafeInteger(facultyId) || facultyId < 1) throw new ApiError('Faculty record not found.', 404)

    const input = updateSchema.parse(await readJson(request))
    const { branches } = await getAcademicOptions()
    const knownBranches = new Set<string>(branches.map((branch) => branch.code))
    if (input.groups.some((group) => !knownBranches.has(group.branch))) {
      throw new ApiError('One or more assigned groups use an unknown branch.', 422)
    }

    const pool = await getPool()
    const facultyResult = await pool.request()
      .input('facultyId', sql.Int, facultyId)
      .query<{ id: number }>('SELECT id FROM faculty WHERE id = @facultyId')
    if (!facultyResult.recordset.length) throw new ApiError('Faculty record not found.', 404)

    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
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

      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }

    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the assigned branch, year, and section groups.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty group assignments update failed')
  }
}
