import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'

type StudentRow = {
  id: number
  branch: string
  year: number
  preferred_domain: string | null
  skills: string | string[] | null
  programming_languages: string | string[] | null
  tools: string | string[] | null
}

type ApplicationRow = {
  student_id: number
  company: string
  status: string
  source: string
  created_at: Date
}

type OpportunityRow = {
  source: string
  skills: string | string[] | null
  branches: string | string[] | null
}

type VerificationRow = {
  faculty_id: number
  faculty_name: string
  branch: string
  submitted_at: Date
  reviewed_at: Date
}

function rangeStart(range: string) {
  const now = new Date()
  if (range === '30') return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  if (range === 'sem') return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000)
  return new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)
}

function stringArray(value: string | string[] | null) {
  if (Array.isArray(value)) return value
  if (!value) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error('Stored report skill data is invalid.')
  }
  return parsed
}

function countByLabel(rows: { label: string }[]) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.label, (counts.get(row.label) ?? 0) + 1)
  return [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const params = request.nextUrl.searchParams
    const start = rangeStart(params.get('range') ?? 'ay')
    const branch = params.get('branch') ?? 'All'
    const pool = await getPool()
    const [studentsResult, applicationsResult, opportunitiesResult, verificationsResult] = await Promise.all([
      pool.request()
        .input('branch', sql.VarChar(120), branch)
        .query<StudentRow>(`
          SELECT s.id, s.branch, s.year, s.preferred_domain, s.skills,
                 s.programming_languages, s.tools
          FROM students s
          INNER JOIN users u ON u.id = s.user_id
          WHERE s.is_active = 1 AND u.is_active = 1
            AND (@branch = 'All' OR s.branch = @branch)
        `),
      pool.request()
        .input('branch', sql.VarChar(120), branch)
        .input('start', sql.DateTime, start)
        .query<ApplicationRow>(`
          SELECT a.student_id, i.company, a.status, i.source, a.created_at
          FROM internship_applications a
          INNER JOIN internships i ON i.id = a.internship_id
          INNER JOIN students s ON s.id = a.student_id
          WHERE a.created_at >= @start
            AND (@branch = 'All' OR s.branch = @branch)
        `),
      pool.request()
        .query<OpportunityRow>(`
          SELECT source, skills, branches FROM internships
          WHERE is_active = 1
        `),
      pool.request()
        .input('start', sql.DateTime, start)
        .input('branch', sql.VarChar(120), branch)
        .query<VerificationRow>(`
          SELECT v.reviewer_id AS faculty_id,
                 CONCAT(u.first_name, ' ', u.last_name) AS faculty_name,
                 s.branch, d.created_at AS submitted_at, v.created_at AS reviewed_at
          FROM verifications v
          INNER JOIN documents d ON d.id = v.document_id
          INNER JOIN students s ON s.id = d.student_id
          INNER JOIN faculty f ON f.id = v.reviewer_id
          INNER JOIN users u ON u.id = f.user_id
          WHERE v.created_at >= @start
            AND LOWER(v.decision) = 'verified'
            AND (@branch = 'All' OR s.branch = @branch)
        `),
    ])

    const students = studentsResult.recordset
    const studentById = new Map(students.map((student) => [student.id, student]))
    const applications = applicationsResult.recordset
    const participatingIds = new Set(
      applications.filter((application) => ['Selected', 'Completed'].includes(application.status)).map((application) => application.student_id),
    )

    function participationGroups(key: (student: StudentRow) => string) {
      const groups = new Map<string, { students: number; participating: number }>()
      for (const student of students) {
        const label = key(student) || 'Unassigned'
        const group = groups.get(label) ?? { students: 0, participating: 0 }
        group.students += 1
        if (participatingIds.has(student.id)) group.participating += 1
        groups.set(label, group)
      }
      return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, group]) => ({
        label,
        value: group.participating,
        max: group.students,
        note: group.students ? `${Math.round((group.participating / group.students) * 100)}% (${group.participating}/${group.students})` : '—',
      }))
    }

    const sourceCounts = countByLabel(applications.map((application) => ({
      label: application.source === 'Self-Found'
        ? 'Self-found'
        : application.source === 'College Opportunity'
          ? 'College-posted'
          : application.source === 'Senior Referral'
            ? 'Referral'
            : application.source,
    })))

    const turnaroundGroups = new Map<number, { label: string; totalDays: number; count: number }>()
    for (const verification of verificationsResult.recordset) {
      const group = turnaroundGroups.get(verification.faculty_id) ?? {
        label: verification.faculty_name.trim(),
        totalDays: 0,
        count: 0,
      }
      group.totalDays += Math.max(0, verification.reviewed_at.getTime() - verification.submitted_at.getTime()) / 86_400_000
      group.count += 1
      turnaroundGroups.set(verification.faculty_id, group)
    }

    const opportunities = opportunitiesResult.recordset.filter((opportunity) => {
      if (branch === 'All') return true
      const branches = stringArray(opportunity.branches)
      return branches.length === 0 || branches.includes(branch)
    })
    const requiredSkillCounts = new Map<string, number>()
    for (const opportunity of opportunities) {
      for (const skill of new Set(stringArray(opportunity.skills).map((value) => value.trim()).filter(Boolean))) {
        requiredSkillCounts.set(skill, (requiredSkillCounts.get(skill) ?? 0) + 1)
      }
    }
    const allStudentSkills = students.map((student) => new Set([
      ...stringArray(student.skills),
      ...stringArray(student.programming_languages),
      ...stringArray(student.tools),
    ].map((skill) => skill.trim().toLowerCase())))
    const skillGaps = [...requiredSkillCounts.entries()].map(([skill, demandCount]) => {
      const supplyCount = allStudentSkills.filter((skills) => skills.has(skill.toLowerCase())).length
      return {
        skill,
        demand: opportunities.length ? Math.round((demandCount / opportunities.length) * 100) : 0,
        supply: students.length ? Math.round((supplyCount / students.length) * 100) : 0,
      }
    }).sort((a, b) => (b.demand - b.supply) - (a.demand - a.supply)).slice(0, 10)

    return NextResponse.json({
      byBranch: participationGroups((student) => student.branch),
      byYear: participationGroups((student) => `Year ${student.year}`),
      companies: countByLabel(applications.map((application) => ({ label: application.company.trim() })).filter((row) => row.label)).slice(0, 8),
      domains: countByLabel(applications.map((application) => ({
        label: studentById.get(application.student_id)?.preferred_domain?.trim() || 'Unspecified',
      }))).slice(0, 8),
      turnaround: [...turnaroundGroups.values()].map((group) => ({
        label: group.label,
        value: Math.round((group.totalDays / group.count) * 10) / 10,
        note: `${Math.round((group.totalDays / group.count) * 10) / 10} days (${group.count} reviews)`,
      })).sort((a, b) => a.value - b.value),
      sourceBreakdown: sourceCounts,
      skillGaps,
    })
  } catch (error) {
    return apiErrorResponse(error, 'Admin reports request failed')
  }
}
