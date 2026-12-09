import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const auditSchema = z.object({
  action: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(80),
  target: z.string().trim().min(1).max(80),
  before: z.record(z.string(), z.string()).optional(),
  after: z.record(z.string(), z.string()).optional(),
})

export async function POST(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
    const input = auditSchema.parse(await readJson(request))
    const details = JSON.stringify({ before: input.before ?? {}, after: input.after ?? {} })
    const pool = await getPool()
    const result = await pool.request()
      .input('actorUserId', sql.Int, user.id)
      .input('action', sql.VarChar(200), input.action)
      .input('category', sql.VarChar(80), input.category)
      .input('target', sql.VarChar(80), input.target)
      .input('details', sql.NVarChar(sql.MAX), details)
      .query<{ id: number }>(`
        INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, details, created_at)
        OUTPUT INSERTED.id
        VALUES (@actorUserId, 'admin', @action, @category, @target, @details, GETUTCDATE())
      `)
    const id = result.recordset[0]?.id
    if (!id) throw new Error('The audit log entry was not saved.')
    return NextResponse.json({ id: String(id) }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid audit entry.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin audit entry save failed')
  }
}
