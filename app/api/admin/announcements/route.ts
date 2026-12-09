import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'

import { authenticate } from '@/lib/server/auth'
import { getAcademicOptions } from '@/lib/server/academic-options'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'

const announcementSchema = z.object({
  title: z.string().trim().min(5).max(200),
  body: z.string().trim().min(10).max(10_000),
  link: z.string().url().optional().or(z.literal('')),
  role: z.enum(['Students', 'Faculty', 'Everyone']),
  branches: z.array(z.string().trim().min(1).max(20)).max(100),
  years: z.array(z.number().int().min(1).max(10)).max(10),
  section: z.string().trim().max(10),
})

type RecipientRow = { id: number }
type AnnouncementHistoryRow = {
  id: number
  title: string
  message: string
  link: string | null
  audience: string
  recipients: number
  in_app_saved: number
  emails_sent: number
  emails_failed: number
  opened: number
  status: 'Sent' | 'Sending'
  created_at: Date
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
    const pool = await getPool()
    const result = await pool.request().query<AnnouncementHistoryRow>(`
      SELECT h.id, h.title, h.message, h.link, h.audience, h.recipients, h.in_app_saved, h.emails_sent, h.emails_failed, h.status, h.created_at,
             (SELECT COUNT(*) FROM notifications n WHERE n.dedupe_key = h.dedupe_key AND n.read_at IS NOT NULL) AS opened
      FROM admin_announcement_history h
      ORDER BY h.created_at DESC, h.id DESC
    `)
    return NextResponse.json({
      announcements: result.recordset.map((row) => ({
        id: String(row.id),
        title: row.title,
        body: row.message,
        ...(row.link ? { link: row.link } : {}),
        audience: row.audience,
        recipients: row.recipients,
        delivered: row.emails_sent,
        inAppSaved: row.in_app_saved,
        opened: row.opened,
        status: row.status,
        date: row.created_at.toISOString().slice(0, 16).replace('T', ' '),
        ...(row.emails_failed ? { emailsFailed: row.emails_failed } : {}),
      })),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return apiErrorResponse(error, 'Admin announcement history request failed')
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const input = announcementSchema.parse(await readJson(request))
    const academicOptions = await getAcademicOptions()
    const activeBranches = new Set(academicOptions.branches.map(({ code }) => code))
    if (input.branches.some((branch) => !activeBranches.has(branch))) {
      throw new ApiError('Select active college branches.', 422)
    }
    const pool = await getPool()
    const query = pool.request()
      .input('role', sql.VarChar(20), input.role)
      .input('hasBranches', sql.Bit, input.branches.length > 0)
      .input('hasYears', sql.Bit, input.years.length > 0)
      .input('section', sql.VarChar(10), input.section === 'All' ? null : input.section)
    const branchClauses: string[] = []
    input.branches.forEach((branch, index) => {
      const parameter = `branch${index}`
      query.input(parameter, sql.VarChar(20), branch)
      branchClauses.push(`@${parameter}`)
    })
    const yearClauses: string[] = []
    input.years.forEach((year, index) => {
      const parameter = `year${index}`
      query.input(parameter, sql.Int, year)
      yearClauses.push(`@${parameter}`)
    })
    const branchFilter = branchClauses.length
      ? `(${branchClauses.map((branch) => `(s.branch = ${branch} OR d.code = ${branch})`).join(' OR ')})`
      : '1 = 1'
    const yearFilter = yearClauses.length ? `s.year IN (${yearClauses.join(', ')})` : '1 = 1'
    const recipientResult = await query.query<RecipientRow>(`
      SELECT DISTINCT u.id
      FROM users u
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN faculty f ON f.user_id = u.id
      LEFT JOIN departments d ON d.id = COALESCE(s.department_id, f.department_id)
      WHERE u.is_active = 1
        AND (
          (@role = 'Students' AND u.role = 'student' AND s.is_active = 1)
          OR (@role = 'Faculty' AND u.role = 'faculty' AND f.is_active = 1 AND f.is_verified = 1)
          OR (@role = 'Everyone' AND (
            (u.role = 'student' AND s.is_active = 1)
            OR (u.role = 'faculty' AND f.is_active = 1 AND f.is_verified = 1)
          ))
        )
        AND (@hasBranches = 0 OR ${branchFilter})
        AND (@hasYears = 0 OR (u.role = 'faculty' OR ${yearFilter}))
        AND (@section IS NULL OR u.role = 'faculty' OR s.section = @section)
    `)
    const userIds = recipientResult.recordset.map((row) => row.id)
    if (!userIds.length) throw new ApiError('There are no active users in this audience.', 422)
    const dedupeKey = `admin-announcement:${randomUUID()}`
    const branchNames = new Map(academicOptions.branches.map(({ code, name }) => [code, name]))
    const audience = [
      input.role,
      input.branches.length ? input.branches.map((code) => branchNames.get(code) ?? code).join(', ') : 'All branches',
      input.role !== 'Faculty' && input.years.length ? `Years ${[...input.years].sort().join(', ')}` : null,
      input.role !== 'Faculty' && input.section !== 'All' ? `Section ${input.section}` : null,
    ].filter(Boolean).join(' · ')
    const history = await pool.request()
      .input('userId', sql.Int, user.id)
      .input('title', sql.NVarChar(200), input.title)
      .input('message', sql.NVarChar(sql.MAX), input.body)
      .input('link', sql.VarChar(500), input.link || null)
      .input('audience', sql.NVarChar(1000), audience)
      .input('dedupeKey', sql.VarChar(160), dedupeKey)
      .input('recipients', sql.Int, userIds.length)
      .query<{ id: number }>(`
        INSERT INTO admin_announcement_history (
          created_by_user_id, title, message, link, audience, dedupe_key, status, recipients, created_at
        )
        OUTPUT INSERTED.id
        VALUES (@userId, @title, @message, @link, @audience, @dedupeKey, 'Sending', @recipients, GETUTCDATE())
      `)
    const historyId = history.recordset[0]?.id
    if (!historyId) throw new Error('Announcement history could not be initialized.')
    const result = await notify({
      userIds,
      type: 'announcement',
      category: 'announcements',
      title: input.title,
      message: input.body,
      link: input.link || '/notifications',
      metadata: input.link ? { externalLink: input.link } : undefined,
      dedupeKey,
      sendEmail: true,
      emailSubject: input.title,
    })
    await pool.request()
      .input('id', sql.Int, historyId)
      .input('inAppSaved', sql.Int, result.inAppSaved)
      .input('emailsSent', sql.Int, result.emailsSent)
      .input('emailsFailed', sql.Int, result.emailsFailed)
      .query(`
        UPDATE admin_announcement_history
        SET status = 'Sent', in_app_saved = @inAppSaved, emails_sent = @emailsSent, emails_failed = @emailsFailed
        WHERE id = @id
      `)

    return NextResponse.json({
      status: 'sent',
      recipients: userIds.length,
      inAppSaved: result.inAppSaved,
      emailsSent: result.emailsSent,
      emailsFailed: result.emailsFailed,
    })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Check the announcement fields and try again.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin announcement email failed')
  }
}
