import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getAcademicOptions } from '@/lib/server/academic-options'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'

const updateSchema = z.object({
  role: z.string().trim().min(3).max(200),
  deadline: z.string().date(),
  branches: z.array(z.string().trim().min(1).max(20)).min(1).max(100),
})
const statusSchema = z.object({ status: z.enum(['Open', 'Closed']) })

async function getInternshipId(request: NextRequest, rawId: string) {
  const user = await authenticate(request)
  if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
  const internshipId = Number(rawId)
  if (!Number.isSafeInteger(internshipId) || internshipId < 1) throw new ApiError('Internship listing not found.', 404)
  return internshipId
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ internshipId: string }> },
) {
  try {
    const { internshipId: rawId } = await context.params
    const internshipId = await getInternshipId(request, rawId)
    const input = updateSchema.parse(await readJson(request))
    const { branches } = await getAcademicOptions()
    const activeBranches = new Set(branches.map(({ code }) => code))
    if (input.branches.some((branch) => !activeBranches.has(branch))) {
      throw new ApiError('Select active college branches.', 422)
    }

    const pool = await getPool()
    const result = await pool.request()
      .input('id', sql.Int, internshipId)
      .input('role', sql.VarChar(200), input.role)
      .input('deadline', sql.DateTime, new Date(`${input.deadline}T23:59:59.999Z`))
      .input('branches', sql.NVarChar(sql.MAX), JSON.stringify([...new Set(input.branches)]))
      .query(`
        UPDATE internships
        SET role = @role, deadline = @deadline, branches = @branches
        WHERE id = @id AND COALESCE(publication_status, '') <> 'Removed'
      `)
    if (!result.rowsAffected.some((count) => count > 0)) throw new ApiError('Internship listing not found.', 404)
    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Check the listing details and try again.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin internship update failed')
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ internshipId: string }> },
) {
  try {
    const { internshipId: rawId } = await context.params
    const internshipId = await getInternshipId(request, rawId)
    const { status } = statusSchema.parse(await readJson(request))
    const isActive = status === 'Open'
    const pool = await getPool()
    const result = await pool.request()
      .input('id', sql.Int, internshipId)
      .input('isActive', sql.Bit, isActive)
      .input('status', sql.VarChar(20), status)
      .query(`
        UPDATE internships
        SET is_active = @isActive, publication_status = @status
        WHERE id = @id AND COALESCE(publication_status, '') <> 'Removed'
      `)
    if (!result.rowsAffected.some((count) => count > 0)) throw new ApiError('Internship listing not found.', 404)
    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid internship listing status.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin internship status update failed')
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ internshipId: string }> },
) {
  try {
    const { internshipId: rawId } = await context.params
    const internshipId = await getInternshipId(request, rawId)
    const pool = await getPool()
    const [listingResult, applicantResult] = await Promise.all([
      pool.request()
        .input('id', sql.Int, internshipId)
        .query<{ id: number }>(`
          UPDATE internships
          SET is_active = 0, publication_status = 'Removed'
          OUTPUT INSERTED.id
          WHERE id = @id AND COALESCE(publication_status, '') <> 'Removed'
        `),
      pool.request()
        .input('id', sql.Int, internshipId)
        .query<{ user_id: number }>(`
          SELECT DISTINCT u.id AS user_id
          FROM internship_applications a
          INNER JOIN students s ON s.id = a.student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE a.internship_id = @id AND u.is_active = 1
        `),
    ])
    if (!listingResult.recordset.length) throw new ApiError('Internship listing not found.', 404)
    const userIds = applicantResult.recordset.map(({ user_id }) => user_id)
    if (userIds.length) {
      await notify({
        userIds,
        type: 'internship',
        category: 'internships',
        title: 'Internship listing removed',
        message: 'An internship listing you applied to has been removed by the college administrator.',
        link: '/notifications',
        dedupeKey: `admin-removed-internship:${internshipId}`,
      })
    }
    return NextResponse.json({ status: 'removed', notified: userIds.length })
  } catch (error) {
    return apiErrorResponse(error, 'Admin internship removal failed')
  }
}
