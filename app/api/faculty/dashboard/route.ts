import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { FACULTY_GROUP_SCOPE_SQL } from '@/lib/faculty-groups'

type SummaryRow = {
  students: number
  active_internships: number
  completed_internships: number
  student_requests: number
}

type VerificationCountsRow = {
  pending_verifications: number
  pending_offer_letters: number
  pending_certificates: number
  pending_self_found: number
}

type VerificationRow = {
  id: number
  document_type: string
  first_name: string
  last_name: string
  roll_number: string
  branch: string
  title: string
  file_name: string
  internship_source: string | null
  internship_company: string | null
  internship_role: string | null
  created_at: Date
  status: string
}

type BranchRow = {
  branch: string
  students: number
  interning: number
}

function verificationStatus(value: string) {
  return ({
    pending: 'Pending',
    verified: 'Verified',
    approved: 'Verified',
    rejected: 'Rejected',
    additional_proof_required: 'Additional Proof Required',
  } as Record<string, string>)[value.toLowerCase()] ?? 'Pending'
}

function verificationType(documentType: string, internshipSource: string | null) {
  if (internshipSource?.toLowerCase() === 'self-found') return 'Self-Found'
  return ({
    offer_letter: 'Offer Letter',
    certificate: 'Certificate',
    other: 'Other Document',
  } as Record<string, string>)[documentType.toLowerCase()] ?? 'Other Document'
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'faculty' || user.faculty_id === null) {
      throw new ApiError('Faculty access required.', 403)
    }

    const departmentId = user.department_id
    const departmentCode = user.department_code
    if (departmentId === null || departmentCode === null) {
      return NextResponse.json({
        department: null,
        students: 0,
        activeInternships: 0,
        pendingVerifications: 0,
        completedInternships: 0,
        pendingOfferLetters: 0,
        pendingCertificates: 0,
        pendingSelfFound: 0,
        studentRequests: 0,
        verifications: [],
        branches: [],
      })
    }

    const facultyId = user.faculty_id
    const pool = await getPool()
    const facultyRequest = () => pool.request()
      .input('departmentId', sql.Int, departmentId)
      .input('departmentCode', sql.VarChar(20), departmentCode)
      .input('facultyId', sql.Int, facultyId)

    const [summaryResult, verificationCountsResult, verificationsResult, branchesResult] = await Promise.all([
      facultyRequest().query<SummaryRow>(`
        SELECT
          (SELECT COUNT(*) FROM students s
           WHERE (s.department_id = @departmentId OR s.branch = @departmentCode)
             AND ${FACULTY_GROUP_SCOPE_SQL}) AS students,
          (SELECT COUNT(*) FROM internships i
           WHERE i.is_active = 1
             AND (i.department_id = @departmentId OR i.created_by_faculty_id = @facultyId)) AS active_internships,
          (SELECT COUNT(*) FROM internship_applications a
           INNER JOIN students s ON s.id = a.student_id
           WHERE (s.department_id = @departmentId OR s.branch = @departmentCode)
             AND ${FACULTY_GROUP_SCOPE_SQL}
             AND a.status = 'Completed') AS completed_internships,
          (SELECT COUNT(*) FROM student_requests r
           WHERE r.assigned_faculty_id = @facultyId
             AND r.status IN ('New', 'In progress')) AS student_requests
      `),
      facultyRequest().query<VerificationCountsRow>(`
        SELECT
          COUNT(CASE WHEN LOWER(d.status) = 'pending' THEN 1 END) AS pending_verifications,
          COUNT(CASE WHEN LOWER(d.status) = 'pending'
                     AND d.document_type = 'offer_letter'
                     AND COALESCE(i.source, '') <> 'Self-Found' THEN 1 END) AS pending_offer_letters,
          COUNT(CASE WHEN LOWER(d.status) = 'pending'
                     AND d.document_type = 'certificate'
                     AND COALESCE(i.source, '') <> 'Self-Found' THEN 1 END) AS pending_certificates,
          COUNT(CASE WHEN LOWER(d.status) = 'pending'
                     AND i.source = 'Self-Found' THEN 1 END) AS pending_self_found
        FROM documents d
        INNER JOIN students s ON s.id = d.student_id
        LEFT JOIN internships i ON i.id = d.internship_id
        WHERE d.document_type IN ('offer_letter', 'certificate', 'other')
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `),
      facultyRequest().query<VerificationRow>(`
        SELECT TOP (5)
          d.id, d.document_type, u.first_name, u.last_name, s.roll_number, s.branch,
          d.title, d.file_name, i.source AS internship_source, i.company AS internship_company,
          i.role AS internship_role, d.created_at, d.status
        FROM documents d
        INNER JOIN students s ON s.id = d.student_id
        INNER JOIN users u ON u.id = s.user_id
        LEFT JOIN internships i ON i.id = d.internship_id
        WHERE d.document_type IN ('offer_letter', 'certificate', 'other')
          AND LOWER(d.status) = 'pending'
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
        ORDER BY d.created_at DESC, d.id DESC
      `),
      facultyRequest().query<BranchRow>(`
        SELECT COALESCE(NULLIF(LTRIM(RTRIM(s.branch)), ''), @departmentCode) AS branch,
               COUNT(DISTINCT s.id) AS students,
               COUNT(DISTINCT CASE WHEN a.status IN ('Selected', 'Completed') THEN s.id END) AS interning
        FROM students s
        LEFT JOIN internship_applications a ON a.student_id = s.id
        WHERE (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
        GROUP BY s.branch
        ORDER BY s.branch
      `),
    ])

    const summary = summaryResult.recordset[0]
    const verificationCounts = verificationCountsResult.recordset[0]
    if (!summary || !verificationCounts) throw new Error('Faculty dashboard summary was not returned.')

    return NextResponse.json({
      department: departmentCode,
      students: summary.students,
      activeInternships: summary.active_internships,
      pendingVerifications: verificationCounts.pending_verifications,
      completedInternships: summary.completed_internships,
      pendingOfferLetters: verificationCounts.pending_offer_letters,
      pendingCertificates: verificationCounts.pending_certificates,
      pendingSelfFound: verificationCounts.pending_self_found,
      studentRequests: summary.student_requests,
      verifications: verificationsResult.recordset.map((document) => ({
        id: String(document.id),
        type: verificationType(document.document_type, document.internship_source),
        student: `${document.first_name} ${document.last_name}`.trim(),
        regNo: document.roll_number,
        branch: document.branch,
        company: document.internship_company ?? '',
        role: document.internship_role ?? '',
        submitted: new Date(document.created_at).toISOString().slice(0, 10),
        status: verificationStatus(document.status),
        file: document.file_name,
      })),
      branches: branchesResult.recordset,
    })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js faculty dashboard request failed')
  }
}
