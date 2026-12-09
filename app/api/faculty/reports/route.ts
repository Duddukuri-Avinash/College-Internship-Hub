import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { requirePermission } from '@/lib/server/permissions'
import { FACULTY_GROUP_SCOPE_SQL } from '@/lib/faculty-groups'

type StudentRow = {
  id: number
  section: string | null
  preferred_domain: string | null
}

type ApplicationRow = {
  student_id: number
  section: string | null
  company: string
  created_at: Date
  stipend: number | null
  stipend_max: number | null
}

type DocumentRow = {
  student_id: number
  section: string | null
  status: string
  created_at: Date
}

function rangeStart(range: string) {
  const now = new Date()
  if (range === 'Last 30 days') {
    return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  }
  if (range === 'Academic year') {
    return new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)
  }
  return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000)
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'faculty' || user.faculty_id === null) {
      throw new ApiError('Faculty access required.', 403)
    }
    await requirePermission(user.role, 'export')
    if (user.department_id === null || !user.department_code) {
      return NextResponse.json({
        sectionReport: [],
        domainReport: [],
        companyReport: [],
        stipendReport: [],
        sections: [],
      })
    }

    const range = request.nextUrl.searchParams.get('range') ?? 'This semester'
    const start = rangeStart(range)
    const pool = await getPool()
    const params = () => pool.request()
      .input('departmentId', sql.Int, user.department_id)
      .input('departmentCode', sql.VarChar(20), user.department_code)
      .input('facultyId', sql.Int, user.faculty_id)

    const [studentsResult, applicationsResult, documentsResult] = await Promise.all([
      params().query<StudentRow>(`
        SELECT s.id, s.section, s.preferred_domain
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        WHERE u.is_active = 1
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `),
      params().query<ApplicationRow>(`
        SELECT s.id AS student_id, s.section, i.company, a.created_at,
               i.stipend, i.stipend_max
        FROM internship_applications a
        INNER JOIN students s ON s.id = a.student_id
        INNER JOIN internships i ON i.id = a.internship_id
        WHERE (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `),
      params().query<DocumentRow>(`
        SELECT d.student_id, s.section, d.status, d.created_at
        FROM documents d
        INNER JOIN students s ON s.id = d.student_id
        WHERE d.document_type IN ('offer_letter', 'certificate', 'other')
          AND (s.department_id = @departmentId OR s.branch = @departmentCode)
          AND ${FACULTY_GROUP_SCOPE_SQL}
      `),
    ])

    const applications = applicationsResult.recordset.filter((row) => new Date(row.created_at) >= start)
    const documents = documentsResult.recordset.filter((row) => new Date(row.created_at) >= start)
    const participatedStudentIds = new Set(applications.map((row) => row.student_id))
    const sectionNames = [...new Set(studentsResult.recordset.map((row) => row.section?.trim()).filter((value): value is string => Boolean(value)))].sort()

    const sectionReport = sectionNames.map((section) => {
      const sectionStudents = studentsResult.recordset.filter((row) => (row.section?.trim() || 'Unassigned') === section)
      const sectionStudentIds = new Set(sectionStudents.map((row) => row.id))
      const sectionDocuments = documents.filter((row) => sectionStudentIds.has(row.student_id))
      return {
        section,
        students: sectionStudents.length,
        participated: sectionStudents.filter((row) => participatedStudentIds.has(row.id)).length,
        verified: sectionDocuments.filter((row) => ['verified', 'approved'].includes(row.status.trim().toLowerCase())).length,
        pending: sectionDocuments.filter((row) => row.status.trim().toLowerCase() === 'pending').length,
      }
    })

    function countByLabel(rows: { label: string }[]) {
      const counts = new Map<string, number>()
      rows.forEach(({ label }) => counts.set(label, (counts.get(label) ?? 0) + 1))
      return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
    }

    const domainRows = studentsResult.recordset
      .map((row) => ({ label: row.preferred_domain?.trim() ?? '' }))
      .filter((row) => row.label)
    const companyRows = applications.map((row) => ({ label: row.company.trim() })).filter((row) => row.label)

    const stipendCounts = new Map<string, number>()
    applications.forEach((row) => {
      const stipend = row.stipend ?? row.stipend_max
      if (stipend === null) return
      const label = stipend < 10000 ? 'Below Rs.10K'
        : stipend < 20000 ? 'Rs.10K-Rs.20K'
          : stipend < 50000 ? 'Rs.20K-Rs.50K'
            : 'Above Rs.50K'
      stipendCounts.set(label, (stipendCounts.get(label) ?? 0) + 1)
    })

    return NextResponse.json({
      sectionReport,
      domainReport: countByLabel(domainRows),
      companyReport: countByLabel(companyRows),
      stipendReport: [...stipendCounts.entries()].map(([label, value]) => ({ label, value })),
      sections: sectionNames,
    })
  } catch (error) {
    return apiErrorResponse(error, 'Faculty reports request failed')
  }
}
