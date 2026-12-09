import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { FACULTY_GROUP_SCOPE_SQL } from '@/lib/faculty-groups'
import { notify } from '@/lib/server/notifications'
import { requirePermission } from '@/lib/server/permissions'

const updateSchema = z.object({
  decision: z.enum(['verified', 'rejected', 'additional_proof_required']),
  notes: z.string().max(2000).optional().default(''),
})

type DocumentOwnerRow = {
  id: number
  student_id: number
  title: string
  document_type: string
  student_user_id: number
  internship_id: number | null
  internship_source: string | null
  internship_company: string | null
  internship_role: string | null
}

function verificationStatus(value: string) {
  return ({
    verified: 'Verified',
    rejected: 'Rejected',
    additional_proof_required: 'Additional Proof Required',
  } as Record<string, string>)[value]
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ documentId: string }> }) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'faculty' || user.faculty_id === null) throw new ApiError('Faculty access required.', 403)
    await requirePermission(user.role, 'verify')
    if (user.department_id === null || !user.department_code) {
      throw new ApiError('Faculty department was not found.', 404)
    }
    const { documentId: rawId } = await context.params
    const documentId = Number(rawId)
    if (!Number.isSafeInteger(documentId) || documentId < 1) throw new ApiError('Document not found.', 404)
    const input = updateSchema.parse(await readJson(request))
    const pool = await getPool()
    const documentResult = await pool
      .request()
      .input('documentId', sql.Int, documentId)
      .input('departmentId', sql.Int, user.department_id)
      .input('departmentCode', sql.VarChar(20), user.department_code)
      .input('facultyId', sql.Int, user.faculty_id)
      .query<DocumentOwnerRow>(`
        SELECT d.id, d.student_id, d.title, d.document_type, s.user_id AS student_user_id,
               d.internship_id, i.source AS internship_source, i.company AS internship_company,
               i.role AS internship_role
        FROM documents d
        INNER JOIN students s ON s.id = d.student_id
        LEFT JOIN internships i ON i.id = d.internship_id
        WHERE d.id = @documentId AND d.document_type <> 'resume'
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `)
    const document = documentResult.recordset[0]
    if (!document) throw new ApiError('Document not found.', 404)

    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    let verificationId: number
    let internshipPublished = false
    try {
      await transaction
        .request()
        .input('documentId', sql.Int, document.id)
        .input('decision', sql.VarChar(40), input.decision)
        .query('UPDATE documents SET status = @decision WHERE id = @documentId')
      const verificationResult = await transaction
        .request()
        .input('studentId', sql.Int, document.student_id)
        .input('documentId', sql.Int, document.id)
        .input('reviewerId', sql.Int, user.faculty_id)
        .input('decision', sql.VarChar(40), input.decision)
        .input('notes', sql.NVarChar(sql.MAX), input.notes.trim() || null)
        .input('verifiedAt', sql.DateTime, input.decision === 'verified' ? new Date() : null)
        .query<{ id: number }>(`
          INSERT INTO verifications (student_id, document_id, reviewer_id, decision, notes, verified_at, created_at)
          OUTPUT INSERTED.id
          VALUES (@studentId, @documentId, @reviewerId, @decision, @notes, @verifiedAt, GETUTCDATE())
        `)
      verificationId = verificationResult.recordset[0].id
      if (document.internship_id !== null && document.internship_source === 'Self-Found') {
        const publicationResult = await transaction
          .request()
          .input('internshipId', sql.Int, document.internship_id)
          .input('decision', sql.VarChar(40), input.decision)
          .query<{ wasActive: boolean }>(`
            UPDATE internships
            SET is_verified = CASE WHEN @decision = 'verified' THEN 1 ELSE 0 END,
                is_active = CASE WHEN @decision = 'verified' THEN 1 ELSE 0 END
            OUTPUT DELETED.is_active AS wasActive
            WHERE id = @internshipId
              AND source = 'Self-Found'
              AND created_by_student_id IS NOT NULL
          `)
        internshipPublished = input.decision === 'verified'
          && publicationResult.recordset[0]?.wasActive === false
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }

    const status = verificationStatus(input.decision)
    const typeLabel = ({ offer_letter: 'offer letter', certificate: 'certificate' } as Record<string, string>)[document.document_type] ?? 'document'
    const name = `"${document.title}"`
    const note = input.notes.trim()

    await notify({
      userId: document.student_user_id,
      type: 'verification',
      category: 'experiences',
      title: input.decision === 'verified'
        ? `${typeLabel[0].toUpperCase()}${typeLabel.slice(1)} verified`
        : input.decision === 'rejected'
          ? `${typeLabel[0].toUpperCase()}${typeLabel.slice(1)} rejected`
          : `More proof needed for your ${typeLabel}`,
      message: input.decision === 'verified'
        ? `Your ${typeLabel} ${name} has been verified by faculty.`
        : input.decision === 'rejected'
          ? `Your ${typeLabel} ${name} was rejected.${note ? ` Reason: ${note}` : ''}`
          : `More proof is required for your ${typeLabel} ${name}.${note ? ` Faculty note: ${note}` : ''}`,
      link: '/notifications',
      dedupeKey: `document-review:${document.id}:${verificationId}`,
      sendEmail: true,
    })

    if (internshipPublished && document.internship_id !== null) {
      try {
        const recipients = await pool.request().query<{ user_id: number }>(`
          SELECT s.user_id
          FROM students s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.is_active = 1 AND u.is_active = 1 AND u.role = 'student'
        `)
        const userIds = recipients.recordset.map((recipient) => recipient.user_id)
        if (userIds.length > 0) {
          const company = document.internship_company ?? 'A new company'
          const role = document.internship_role ?? 'An internship'
          await notify({
            userIds,
            type: 'internship',
            category: 'internships',
            title: `New verified internship at ${company}`,
            message: `${role} at ${company} has been verified by faculty. View the details and apply using the application link in Find Internships.`,
            link: '/notifications',
            metadata: { internshipId: document.internship_id },
            dedupeKey: `self-found-internship-published:${document.internship_id}:${verificationId}`,
            sendEmail: true,
            emailSubject: `New verified internship: ${company}`,
          })
        }
      } catch (error) {
        console.error(`Unable to notify students about approved internship ${document.internship_id}:`, error)
      }
    }

    return NextResponse.json({ status })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid verification decision.' }, { status: 422 })
    return apiErrorResponse(error, 'Next.js faculty verification update failed')
  }
}
