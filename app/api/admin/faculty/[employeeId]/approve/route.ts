import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'

export async function POST(request: NextRequest, context: { params: Promise<{ employeeId: string }> }) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const { employeeId: rawEmployeeId } = await context.params
    const employeeId = rawEmployeeId.trim().toUpperCase()
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    let facultyRecord: { user_id: number; faculty_id: number } | undefined
    try {
      const result = await transaction
        .request()
        .input('employeeId', sql.VarChar(50), employeeId)
        .query<{ user_id: number; faculty_id: number }>(`
          UPDATE f
          SET is_verified = 1, is_active = 1, registration_status = 'Approved',
              registration_note = NULL, reviewed_at = GETUTCDATE()
          OUTPUT INSERTED.user_id, INSERTED.id AS faculty_id
          FROM faculty f
          WHERE f.employee_id = @employeeId;
          UPDATE u
          SET is_active = 1, updated_at = GETUTCDATE()
          FROM users u
          INNER JOIN faculty f ON f.user_id = u.id
          WHERE f.employee_id = @employeeId;
        `)
      facultyRecord = result.recordset[0]
      if (!facultyRecord) throw new ApiError('Faculty registration not found.', 404)
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    if (!facultyRecord) throw new ApiError('Faculty registration not found.', 404)

    await notify({
      userId: facultyRecord.user_id,
      type: 'account',
      category: 'account',
      title: 'Faculty account approved',
      message: 'Your faculty account has been approved. You can now access faculty features.',
      link: '/notifications',
      dedupeKey: `faculty-approved:${employeeId}`,
      sendEmail: true,
    })
    return NextResponse.json({ status: 'approved', facultyId: String(facultyRecord.faculty_id) })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js faculty approval failed')
  }
}
