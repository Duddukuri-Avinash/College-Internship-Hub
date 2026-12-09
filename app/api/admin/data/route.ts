import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import { getProfileCompletion } from '@/lib/student-metrics'
import { formatFacultyGroup } from '@/lib/faculty-groups'

type FacultyRow = {
  id: number
  first_name: string
  last_name: string
  employee_id: string
  department_code: string | null
  designation: string
  email: string
  is_active: boolean
  user_active: boolean
  is_verified: boolean
  registration_status: string | null
  registration_note: string | null
  created_at: Date
}

type FacultyGroupRow = {
  faculty_id: number
  branch_code: string
  year: number
  section_name: string
}

type StudentRow = {
  id: number
  first_name: string
  last_name: string
  roll_number: string
  branch: string
  department_code: string | null
  year: number
  section: string | null
  email: string
  phone: string | null
  cgpa: number | null
  skills: string | string[] | null
  programming_languages: string | string[] | null
  tools: string | string[] | null
  certifications: string | string[] | null
  linked_in: string | null
  github: string | null
  preferred_domain: string | null
  preferred_mode: string | null
  preferred_location: string | null
  resume_file_name: string | null
  user_active: boolean
  student_active: boolean
}

type ApplicationRow = {
  student_id: number
  status: string
}

type DocumentRow = {
  student_id: number
  title: string
  file_name: string
  document_type: string
  status: string
  created_at: Date
}

type ListingRow = {
  id: number
  role: string
  company: string
  source: string
  branches: string | string[] | null
  deadline: Date | null
  is_active: boolean
  applicant_count: number
}

type AuditRow = {
  id: number
  actor_name: string | null
  actor_role: string
  action: string
  target_type: string | null
  target_id: string | null
  details: string | null
  created_at: Date
}

type AuditDetails = {
  before?: Record<string, string>
  after?: Record<string, string>
}

type FacultyVerificationStatsRow = {
  faculty_id: number
  verified_this_month: number
  average_turnaround_days: number | null
}

type FacultyRequestWorkloadRow = {
  faculty_id: number
  pending_requests: number
}

type CountRow = {
  count: number
}

function parseStringArray(value: string | string[] | null): string[] {
  if (Array.isArray(value)) return value
  if (!value) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('Stored student profile data is invalid.')
  return parsed.filter((item): item is string => typeof item === 'string')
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

function auditDetails(value: string | null): AuditDetails {
  if (!value) return {}
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const details = parsed as Record<string, unknown>
    const strings = (entry: unknown) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined
      return Object.fromEntries(Object.entries(entry).filter((item): item is [string, string] => typeof item[1] === 'string'))
    }
    return { before: strings(details.before), after: strings(details.after) }
  } catch {
    return {}
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const pool = await getPool()
    const [facultyResult, facultyGroupsResult, studentsResult, applicationsResult, documentsResult, listingsResult, auditResult, facultyVerificationStatsResult, facultyRequestWorkloadResult, unassignedVerificationCountResult] = await Promise.all([
      pool.request().query<FacultyRow>(`
        SELECT f.id, u.first_name, u.last_name, f.employee_id, d.code AS department_code,
               f.designation, u.email, f.is_active, u.is_active AS user_active,
               f.is_verified, f.registration_status, f.registration_note, f.created_at
        FROM faculty f
        INNER JOIN users u ON u.id = f.user_id
        LEFT JOIN departments d ON d.id = f.department_id
        ORDER BY f.created_at DESC
      `),
      pool.request().query<FacultyGroupRow>(`
        SELECT faculty_id, branch_code, year, section_name
        FROM faculty_group_assignments
        ORDER BY branch_code, year, section_name
      `),
      pool.request().query<StudentRow>(`
        SELECT s.id, u.first_name, u.last_name, s.roll_number, s.branch, d.code AS department_code,
               s.year, s.section, u.email, s.phone, s.cgpa, s.skills, s.programming_languages,
               s.tools, s.certifications, s.linked_in, s.github, s.preferred_domain,
               s.preferred_mode, s.preferred_location,
               s.resume_file_name, s.is_active AS student_active, u.is_active AS user_active
        FROM students s
        INNER JOIN users u ON u.id = s.user_id
        LEFT JOIN departments d ON d.id = s.department_id
        ORDER BY s.created_at DESC
      `),
      pool.request().query<ApplicationRow>(`
        SELECT student_id, status FROM internship_applications
      `),
      pool.request().query<DocumentRow>(`
        SELECT student_id, title, file_name, document_type, status, created_at
        FROM documents
        WHERE student_id IS NOT NULL
        ORDER BY created_at DESC
      `),
      pool.request().query<ListingRow>(`
        SELECT i.id, i.role, i.company, i.source, i.branches, i.deadline, i.is_active,
               (SELECT COUNT(*) FROM internship_applications a WHERE a.internship_id = i.id) AS applicant_count
        FROM internships i
        WHERE COALESCE(i.publication_status, '') <> 'Removed'
        ORDER BY i.created_at DESC
      `),
      pool.request().query<AuditRow>(`
        SELECT TOP (100) al.id,
               NULLIF(LTRIM(RTRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')))), '') AS actor_name,
               al.actor_role, al.action, al.target_type, al.target_id, al.details, al.created_at
        FROM audit_logs al
        LEFT JOIN users u ON u.id = al.actor_user_id
        ORDER BY al.created_at DESC, al.id DESC
      `),
      pool.request().query<FacultyVerificationStatsRow>(`
        SELECT v.reviewer_id AS faculty_id,
               SUM(CASE
                 WHEN LOWER(v.decision) = 'verified'
                   AND v.created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
                 THEN 1 ELSE 0
               END) AS verified_this_month,
               AVG(CASE
                 WHEN d.created_at IS NOT NULL AND v.created_at >= d.created_at
                 THEN CAST(DATEDIFF(SECOND, d.created_at, v.created_at) AS FLOAT) / 86400.0
                 ELSE NULL
               END) AS average_turnaround_days
        FROM verifications v
        INNER JOIN documents d ON d.id = v.document_id
        WHERE v.reviewer_id IS NOT NULL
        GROUP BY v.reviewer_id
      `),
      pool.request().query<FacultyRequestWorkloadRow>(`
        SELECT assigned_faculty_id AS faculty_id, COUNT(*) AS pending_requests
        FROM student_requests
        WHERE assigned_faculty_id IS NOT NULL AND status IN ('New', 'In progress')
        GROUP BY assigned_faculty_id
      `),
      pool.request().query<CountRow>(`
        SELECT COUNT(*) AS count
        FROM documents
        WHERE document_type <> 'resume' AND LOWER(status) = 'pending'
      `),
    ])

    const applications = new Map<number, string[]>()
    for (const row of applicationsResult.recordset) {
      applications.set(row.student_id, [...(applications.get(row.student_id) ?? []), row.status])
    }
    const documents = new Map<number, DocumentRow[]>()
    for (const row of documentsResult.recordset) {
      documents.set(row.student_id, [...(documents.get(row.student_id) ?? []), row])
    }

    const verificationStats = new Map(
      facultyVerificationStatsResult.recordset.map((stats) => [stats.faculty_id, stats]),
    )
    const requestWorkload = new Map(
      facultyRequestWorkloadResult.recordset.map((workload) => [workload.faculty_id, workload.pending_requests]),
    )
    const facultyGroups = new Map<number, string[]>()
    for (const group of facultyGroupsResult.recordset) {
      const groups = facultyGroups.get(group.faculty_id) ?? []
      groups.push(formatFacultyGroup({
        branch: group.branch_code,
        year: group.year,
        section: group.section_name,
      }))
      facultyGroups.set(group.faculty_id, groups)
    }
    const faculty = facultyResult.recordset.map((row) => {
      const stats = verificationStats.get(row.id)
      return {
        id: String(row.id),
        name: `${row.first_name} ${row.last_name}`.trim(),
        empId: row.employee_id,
        dept: row.department_code ?? 'Unassigned',
        designation: row.designation,
        email: row.email,
        roles: ['Faculty Mentor'],
        groups: facultyGroups.get(row.id) ?? [],
        status: row.is_active && row.user_active ? 'Active' : 'Inactive',
        verified: Number(stats?.verified_this_month ?? 0),
        turnaround: stats?.average_turnaround_days ? Math.round(stats.average_turnaround_days * 10) / 10 : 0,
        pending: { verifications: 0, requests: requestWorkload.get(row.id) ?? 0, reviews: 0 },
      }
    })
    const approvals = facultyResult.recordset.map((row) => ({
      id: String(row.id),
      name: `${row.first_name} ${row.last_name}`.trim(),
      empId: row.employee_id,
      dept: row.department_code ?? 'Unassigned',
      designation: row.designation,
      email: row.email,
      date: new Date(row.created_at).toISOString(),
      status: row.is_verified
        ? 'Approved'
        : row.registration_status === 'Rejected'
          ? 'Rejected'
          : row.registration_status === 'Correction requested'
            ? 'Correction requested'
            : 'Pending',
      ...(row.registration_note ? { note: row.registration_note } : {}),
    }))
    const students = studentsResult.recordset.map((row) => {
      const studentApplications = applications.get(row.id) ?? []
      const studentDocuments = documents.get(row.id) ?? []
      return {
        id: String(row.id),
        name: `${row.first_name} ${row.last_name}`.trim(),
        roll: row.roll_number,
        branch: row.branch || row.department_code || '',
        year: row.year,
        section: row.section ?? '',
        email: row.email,
        phone: row.phone ?? '',
        cgpa: row.cgpa ?? 0,
        status: row.student_active && row.user_active ? 'Active' : 'Inactive',
        internship: studentApplications.includes('Completed')
          ? 'Completed'
          : studentApplications.includes('Selected')
            ? 'Interning'
            : studentApplications.includes('Applied')
              ? 'Applied'
              : 'None',
        internships: studentApplications.filter((status) => ['Selected', 'Completed'].includes(status)).length,
        profile: getProfileCompletion({
          branch: row.branch,
          year: row.year,
          section: row.section ?? 'Unassigned',
          skills: parseStringArray(row.skills),
          languages: parseStringArray(row.programming_languages),
          tools: parseStringArray(row.tools),
          certifications: parseStringArray(row.certifications),
          linkedin: row.linked_in ?? '',
          github: row.github ?? '',
          domain: row.preferred_domain ?? '',
          mode: row.preferred_mode ?? '',
          location: row.preferred_location ?? '',
        }, Boolean(row.resume_file_name || studentDocuments.some((doc) => doc.document_type === 'resume'))),
        resume: row.resume_file_name || studentDocuments.some((doc) => doc.document_type === 'resume') ? 100 : 0,
        docs: studentDocuments.map((doc) => ({
          name: doc.title || doc.file_name,
          status: verificationStatus(doc.status),
        })),
        activity: studentDocuments.map((doc) => ({
          time: new Date(doc.created_at).toISOString(),
          text: `Uploaded ${doc.title || doc.file_name}`,
        })),
      }
    })

    const listings = listingsResult.recordset.map((listing) => ({
      id: String(listing.id),
      role: listing.role,
      company: listing.company,
      source: listing.source === 'College Opportunity'
        ? 'College'
        : listing.source === 'Senior Referral'
          ? 'Referral'
          : 'Self-Found',
      branches: parseStringArray(listing.branches),
      deadline: listing.deadline ? new Date(listing.deadline).toISOString().slice(0, 10) : '',
      status: listing.is_active ? 'Open' : 'Closed',
      applicants: Number(listing.applicant_count ?? 0),
    }))

    const auditCategories = new Set(['Verification', 'Opportunity', 'Settings', 'Moderation', 'User management', 'Announcement'])
    const audit = auditResult.recordset.map((entry) => {
      const targetType = entry.target_type?.trim() ?? ''
      const category = auditCategories.has(targetType) ? targetType : 'Settings'
      return {
        id: String(entry.id),
        actor: entry.actor_name || entry.actor_role || 'System',
        action: entry.action,
        category,
        target: entry.target_id || entry.target_type || 'Platform',
        time: new Date(entry.created_at).toISOString(),
        ...auditDetails(entry.details),
      }
    })

    return NextResponse.json({
      faculty,
      approvals,
      students,
      listings,
      audit,
      unassignedVerificationCount: Number(unassignedVerificationCountResult.recordset[0]?.count ?? 0),
    })
  } catch (error) {
    return apiErrorResponse(error, 'Next.js admin data request failed')
  }
}
