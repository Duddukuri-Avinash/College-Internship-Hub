import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'

const reviewSchema = z.object({
  status: z.enum(['Rejected', 'Correction requested']),
  note: z.string().trim().min(5).max(2000),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ employeeId: string }> },
) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const { employeeId } = await context.params
    const input = reviewSchema.parse(await readJson(request))
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    let facultyResult: { user_id: number } | undefined
    try {
      const result = await transaction.request()
        .input('employeeId', sql.VarChar(50), employeeId.trim().toUpperCase())
        .input('status', sql.VarChar(30), input.status)
        .input('note', sql.NVarChar(2000), input.note)
        .query<{ user_id: number }>(`
          UPDATE f
          SET registration_status = @status, registration_note = @note, reviewed_at = GETUTCDATE(),
              is_active = CASE WHEN @status = 'Rejected' THEN 0 ELSE f.is_active END
          OUTPUT INSERTED.user_id
          FROM faculty f
          WHERE f.employee_id = @employeeId AND f.is_verified = 0
        `)
      facultyResult = result.recordset[0]
      if (!facultyResult) throw new ApiError('Pending faculty registration not found.', 404)
      if (input.status === 'Rejected') {
        await transaction.request()
          .input('userId', sql.Int, facultyResult.user_id)
          .query('UPDATE users SET is_active = 0, updated_at = GETUTCDATE() WHERE id = @userId')
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    if (!facultyResult) throw new ApiError('Pending faculty registration not found.', 404)

    await notify({
      userId: facultyResult.user_id,
      type: 'account',
      category: 'account',
      title: input.status === 'Rejected' ? 'Faculty registration rejected' : 'Faculty registration needs correction',
      message: input.note,
      link: '/notifications',
      dedupeKey: `faculty-review:${employeeId}:${input.status}:${Date.now()}`,
      sendEmail: true,
      emailSubject: input.status === 'Rejected' ? 'Faculty registration decision' : 'Faculty registration correction requested',
    })

    return NextResponse.json({ status: input.status })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Add a review note with at least 5 characters.' }, { status: 422 })
    return apiErrorResponse(error, 'Faculty registration review failed')
  }
}
