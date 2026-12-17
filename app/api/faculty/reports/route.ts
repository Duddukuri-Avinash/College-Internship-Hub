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

type HackathonReportRow = {
  id: number
  title: string
  description: string
  organizer: string
  event_date: string
  registration_deadline: string
  venue: string
  audience: string
  cash_prize: number | null
  grant_details: string
  support_details: string
  max_team_size: number | null
  registration_fee: number | null
  expo_fee: number | null
  registration_url: string
  problem_statements_url: string
  event_website_url: string
  contact_phone: string
  contact_email: string
  call_to_action: string
  status: string
  internhub_attended_count: number
  external_attended_count: number
}

type HackathonParticipationTotals = {
  internhub_attended: number
  external_attended: number
  outside_colleges: number
}

type HackathonCollegeAttendanceRow = {
  hackathon_id: number
  college_name: string
  department: string
  year_of_study: string
  team_count: number
  attended_count: number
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
    const range = request.nextUrl.searchParams.get('range') ?? 'Last 6 months'
    const section = request.nextUrl.searchParams.get('section') ?? 'all'
    const start = rangeStart(range)
    const pool = await getPool()
    const [hackathonResult, hackathonTotalsResult, hackathonCollegeResult] = await Promise.all([
      pool.request()
        .input('start', sql.DateTime, start)
        .query<HackathonReportRow>(`
        SELECT h.id, h.title, h.description, h.organizer,
               CONVERT(varchar(10), h.event_date, 23) AS event_date,
               CONVERT(varchar(10), h.registration_deadline, 23) AS registration_deadline,
               h.venue, h.audience, h.cash_prize, h.grant_details, h.support_details,
               h.max_team_size, h.registration_fee, h.expo_fee, h.registration_url,
               h.problem_statements_url, h.event_website_url, h.contact_phone, h.contact_email,
               h.call_to_action, h.publication_status AS status,
               (SELECT COUNT(*) FROM hackathon_attendance a WHERE a.hackathon_id = h.id) AS internhub_attended_count,
               (SELECT COUNT(*) FROM hackathon_external_attendance ea WHERE ea.hackathon_id = h.id) AS external_attended_count
        FROM hackathons h
        WHERE h.publication_status = 'Published'
          AND h.event_date >= CONVERT(date, @start)
          AND h.event_date <= CONVERT(date, GETUTCDATE())
        ORDER BY h.event_date DESC, h.id DESC
        `),
      pool.request()
        .input('start', sql.DateTime, start)
        .query<HackathonParticipationTotals>(`
          SELECT
            (SELECT COUNT(DISTINCT a.student_id)
             FROM hackathon_attendance a
             INNER JOIN hackathons h ON h.id = a.hackathon_id
             WHERE h.publication_status = 'Published'
               AND h.event_date >= CONVERT(date, @start)
               AND h.event_date <= CONVERT(date, GETUTCDATE())) AS internhub_attended,
            (SELECT COUNT(*)
             FROM hackathon_external_attendance ea
             INNER JOIN hackathons h ON h.id = ea.hackathon_id
             WHERE h.publication_status = 'Published'
               AND h.event_date >= CONVERT(date, @start)
               AND h.event_date <= CONVERT(date, GETUTCDATE())) AS external_attended,
            (SELECT COUNT(DISTINCT LTRIM(RTRIM(ea.college_name)))
             FROM hackathon_external_attendance ea
             INNER JOIN hackathons h ON h.id = ea.hackathon_id
             WHERE h.publication_status = 'Published'
               AND h.event_date >= CONVERT(date, @start)
               AND h.event_date <= CONVERT(date, GETUTCDATE())) AS outside_colleges
        `),
      pool.request()
        .input('start', sql.DateTime, start)
        .query<HackathonCollegeAttendanceRow>(`
          SELECT ea.hackathon_id, LTRIM(RTRIM(ea.college_name)) AS college_name,
                 COALESCE(NULLIF(LTRIM(RTRIM(ea.department)), ''), 'Not provided') AS department,
                 COALESCE(NULLIF(LTRIM(RTRIM(ea.year_of_study)), ''), 'Not provided') AS year_of_study,
                 COUNT(DISTINCT NULLIF(LTRIM(RTRIM(ea.team_name)), '')) AS team_count,
                 COUNT(*) AS attended_count
          FROM hackathon_external_attendance ea
          INNER JOIN hackathons h ON h.id = ea.hackathon_id
          WHERE h.publication_status = 'Published'
            AND h.event_date >= CONVERT(date, @start)
            AND h.event_date <= CONVERT(date, GETUTCDATE())
          GROUP BY ea.hackathon_id, LTRIM(RTRIM(ea.college_name)),
                   COALESCE(NULLIF(LTRIM(RTRIM(ea.department)), ''), 'Not provided'),
                   COALESCE(NULLIF(LTRIM(RTRIM(ea.year_of_study)), ''), 'Not provided')
          ORDER BY ea.hackathon_id, college_name, department, year_of_study
        `),
    ])
    const collegeAttendanceByHackathon = new Map<number, Map<string, {
      collegeName: string
      attendedCount: number
      breakdown: { department: string; year: string; teamCount: number; attendedCount: number }[]
    }>>()
    hackathonCollegeResult.recordset.forEach((row) => {
      const colleges = collegeAttendanceByHackathon.get(row.hackathon_id) ?? new Map()
      const college = colleges.get(row.college_name) ?? {
        collegeName: row.college_name,
        attendedCount: 0,
        breakdown: [],
      }
      college.attendedCount += row.attended_count
      college.breakdown.push({
        department: row.department,
        year: row.year_of_study,
        teamCount: row.team_count,
        attendedCount: row.attended_count,
      })
      colleges.set(row.college_name, college)
      collegeAttendanceByHackathon.set(row.hackathon_id, colleges)
    })
    const hackathonReport = {
      count: hackathonResult.recordset.length,
      internhubAttended: hackathonTotalsResult.recordset[0]?.internhub_attended ?? 0,
      externalAttended: hackathonTotalsResult.recordset[0]?.external_attended ?? 0,
      outsideColleges: hackathonTotalsResult.recordset[0]?.outside_colleges ?? 0,
      events: hackathonResult.recordset.map((row) => ({
        id: String(row.id),
        title: row.title,
        description: row.description,
        organizer: row.organizer,
        eventDate: row.event_date,
        registrationDeadline: row.registration_deadline,
        venue: row.venue,
        audience: row.audience,
        cashPrize: row.cash_prize,
        grantDetails: row.grant_details,
        supportDetails: row.support_details,
        maxTeamSize: row.max_team_size,
        registrationFee: row.registration_fee,
        expoFee: row.expo_fee,
        registrationUrl: row.registration_url,
        problemStatementsUrl: row.problem_statements_url,
        eventWebsiteUrl: row.event_website_url,
        contactPhone: row.contact_phone,
        contactEmail: row.contact_email,
        callToAction: row.call_to_action,
        status: row.status,
        internhubAttendedCount: row.internhub_attended_count,
        externalAttendedCount: row.external_attended_count,
        collegeBreakdown: [...(collegeAttendanceByHackathon.get(row.id)?.values() ?? [])],
      })),
    }
    if (user.department_id === null || !user.department_code) {
      return NextResponse.json({
        sectionReport: [],
        domainReport: [],
        companyReport: [],
        stipendReport: [],
        sections: [],
        hackathonReport,
      })
    }

    const params = () => pool.request()
      .input('departmentId', sql.Int, user.department_id)
      .input('departmentCode', sql.VarChar(20), user.department_code)
      .input('facultyId', sql.Int, user.faculty_id)

    const [studentsResult, applicationsResult, documentsResult] = await Promise.all([
      params().query<StudentRow>(`
        SELECT s.id, s.section, s.preferred_domain
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        WHERE s.is_active = 1 AND u.is_active = 1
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

    const matchesSection = (value: string | null) => (value?.trim() || 'Unassigned') === section
    const applicationsInRange = applicationsResult.recordset.filter((row) => new Date(row.created_at) >= start)
    const documentsInRange = documentsResult.recordset.filter((row) => new Date(row.created_at) >= start)
    const applications = section === 'all' ? applicationsInRange : applicationsInRange.filter((row) => matchesSection(row.section))
    const documents = section === 'all' ? documentsInRange : documentsInRange.filter((row) => matchesSection(row.section))
    const participatedStudentIds = new Set(applicationsInRange.map((row) => row.student_id))
    const sectionNames = [...new Set(studentsResult.recordset.map((row) => row.section?.trim() || 'Unassigned'))].sort()

    const sectionReport = sectionNames.map((section) => {
      const sectionStudents = studentsResult.recordset.filter((row) => (row.section?.trim() || 'Unassigned') === section)
      const sectionStudentIds = new Set(sectionStudents.map((row) => row.id))
      const sectionDocuments = documentsInRange.filter((row) => sectionStudentIds.has(row.student_id))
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

    const scopedStudents = section === 'all'
      ? studentsResult.recordset
      : studentsResult.recordset.filter((row) => matchesSection(row.section))
    const domainRows = scopedStudents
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
      hackathonReport,
    })
  } catch (error) {
    return apiErrorResponse(error, 'Faculty reports request failed')
  }
}
