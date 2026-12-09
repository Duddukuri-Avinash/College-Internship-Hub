import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { FACULTY_GROUP_SCOPE_SQL } from '@/lib/faculty-groups'

type VerificationDocument = {
  id: number
  document_type: string
  mime_type: string | null
  first_name: string
  last_name: string
  roll_number: string
  branch: string
  title: string
  file_name: string
  internship_company: string | null
  internship_role: string | null
  internship_source: string | null
  internship_description: string | null
  internship_eligibility: string | null
  internship_mode: string | null
  internship_location: string | null
  internship_duration: string | null
  internship_stipend: number | null
  internship_stipend_max: number | null
  internship_deadline: Date | string | null
  internship_link: string | null
  created_at: Date
  status: string
}

function verificationStatus(value: string) {
  return ({
    pending: 'Pending',
    verified: 'Verified',
    approved: 'Verified',
    rejected: 'Rejected',
    additional_proof_required: 'Additional Proof Required',
  } as Record<string, string>)[value] ?? 'Pending'
}

function verificationType(value: string) {
  return ({
    offer_letter: 'Offer Letter',
    certificate: 'Certificate',
    other: 'Other Document',
  } as Record<string, string>)[value.trim().toLowerCase()] ?? 'Experience'
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'faculty' || user.faculty_id === null) throw new ApiError('Faculty access required.', 403)
    if (user.department_id === null || !user.department_code) return NextResponse.json({ verifications: [] })

    const pool = await getPool()
    const result = await pool
      .request()
      .input('departmentId', sql.Int, user.department_id)
      .input('departmentCode', sql.VarChar(20), user.department_code)
      .input('facultyId', sql.Int, user.faculty_id)
      .query<VerificationDocument>(`
        SELECT d.id, d.document_type, d.mime_type, u.first_name, u.last_name, s.roll_number, s.branch,
               d.title, d.file_name, i.company AS internship_company, i.role AS internship_role,
               i.source AS internship_source, i.description AS internship_description,
               i.eligibility AS internship_eligibility, i.mode AS internship_mode,
               i.location AS internship_location, i.duration AS internship_duration,
               i.stipend AS internship_stipend, i.stipend_max AS internship_stipend_max,
               i.deadline AS internship_deadline,
               i.link AS internship_link, d.created_at, d.status
        FROM documents d
        INNER JOIN students s ON s.id = d.student_id
        INNER JOIN users u ON u.id = s.user_id
        LEFT JOIN internships i ON i.id = d.internship_id
        WHERE d.document_type IN ('offer_letter', 'certificate', 'other')
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
        ORDER BY d.created_at DESC
      `)
    return NextResponse.json({
      verifications: result.recordset.map((document) => ({
        id: String(document.id),
        documentId: String(document.id),
        type: document.internship_source === 'Self-Found' ? 'Self-Found' : verificationType(document.document_type),
        documentType: verificationType(document.document_type),
        documentTitle: document.title,
        mimeType: document.mime_type,
        student: `${document.first_name} ${document.last_name}`.trim(),
        regNo: document.roll_number,
        branch: document.branch,
        company: document.internship_company ?? '',
        role: document.internship_role ?? '',
        submitted: new Date(document.created_at).toISOString().slice(0, 10),
        status: verificationStatus(document.status),
        file: document.file_name,
        description: document.internship_description,
        eligibility: document.internship_eligibility,
        mode: document.internship_mode,
        location: document.internship_location,
        duration: document.internship_duration,
        stipend: document.internship_stipend,
        stipendMax: document.internship_stipend_max,
        deadline: document.internship_deadline
          ? new Date(document.internship_deadline).toISOString().slice(0, 10)
          : null,
        applicationLink: document.internship_link,
      })),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js faculty verifications request failed')
  }
}
