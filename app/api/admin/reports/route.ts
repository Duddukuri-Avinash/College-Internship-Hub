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

type ContestEventRow = {
  id: number
  title: string
  event_date: Date
  organizer_name: string
  attended_count: number
}

type ScheduledActivityRow = {
  id: number
  title: string
  activity_name: string
  category: 'sports' | 'cultural'
  starts_at: Date
  organizer_name: string
  interested_count: number
  attended_count: number
}

type ActivityParticipationTotals = {
  interested: number
  attended: number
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
    const [studentsResult, applicationsResult, opportunitiesResult, verificationsResult, contestsResult, activitiesResult, activityTotalsResult] = await Promise.all([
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
      pool.request()
        .input('start', sql.DateTime, start)
        .query<ContestEventRow>(`
          SELECT p.id, p.title, p.event_date,
                 (SELECT COUNT(*) FROM student_contest_attendance a WHERE a.post_id = p.id) AS attended_count,
                 LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))) AS organizer_name
          FROM student_contest_posts p
          INNER JOIN students s ON s.id = p.created_by_student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE p.type = 'contest' AND p.event_date >= CONVERT(date, @start)
            AND p.event_date <= CONVERT(date, GETUTCDATE())
          ORDER BY p.event_date DESC, p.id DESC
        `),
      pool.request()
        .input('start', sql.DateTime, start)
        .query<ScheduledActivityRow>(`
          SELECT p.id, p.title, p.activity_name, p.category, p.starts_at,
                 LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))) AS organizer_name,
                 (SELECT COUNT(*) FROM student_activity_interests i WHERE i.post_id = p.id) AS interested_count,
                 (SELECT COUNT(*) FROM student_activity_attendance a WHERE a.post_id = p.id) AS attended_count
          FROM student_activity_posts p
          INNER JOIN students s ON s.id = p.created_by_student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE p.post_type = 'scheduled'
            AND p.starts_at >= @start AND p.starts_at <= GETUTCDATE()
          ORDER BY p.starts_at DESC, p.id DESC
        `),
      pool.request()
        .input('start', sql.DateTime, start)
        .query<ActivityParticipationTotals>(`
          SELECT
            (SELECT COUNT(DISTINCT i.student_id)
             FROM student_activity_interests i
             INNER JOIN student_activity_posts p ON p.id = i.post_id
             WHERE p.post_type = 'scheduled' AND p.starts_at >= @start AND p.starts_at <= GETUTCDATE()) AS interested,
            (SELECT COUNT(DISTINCT a.student_id)
             FROM student_activity_attendance a
             INNER JOIN student_activity_posts p ON p.id = a.post_id
             WHERE p.post_type = 'scheduled' AND p.starts_at >= @start AND p.starts_at <= GETUTCDATE()) AS attended
        `),
    ])

    const students = studentsResult.recordset
    const studentById = new Map(students.map((student) => [student.id, student]))
    const applications = applicationsResult.recordset
    const participatingIds = new Set(
      applications.filter((application) => ['Selected', 'Completed'].includes(application.status)).map((application) => application.student_id),
    )
    const averageVerificationDays = verificationsResult.recordset.length
      ? Math.round(verificationsResult.recordset.reduce((total, verification) =>
        total + Math.max(0, verification.reviewed_at.getTime() - verification.submitted_at.getTime()) / 86_400_000, 0)
        / verificationsResult.recordset.length * 10) / 10
      : 0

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

    const contests = contestsResult.recordset.map((event) => ({
      id: String(event.id),
      type: 'Contest' as const,
      title: event.title,
      date: event.event_date.toISOString().slice(0, 10),
      organizer: event.organizer_name,
      interestedCount: 0,
      attendedCount: event.attended_count,
    }))
    const scheduledActivities = activitiesResult.recordset.map((event) => ({
      id: String(event.id),
      type: event.category === 'sports' ? 'Sports activity' as const : 'Cultural activity' as const,
      title: event.title || event.activity_name,
      date: event.starts_at.toISOString(),
      organizer: event.organizer_name,
      interestedCount: event.interested_count,
      attendedCount: event.attended_count,
    }))

    return NextResponse.json({
      metrics: {
        internshipApplications: applications.length,
        successfulInternshipStudents: participatingIds.size,
        verifiedDocuments: verificationsResult.recordset.length,
        averageVerificationDays,
      },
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
      eventReport: {
        contestsConducted: contests.length,
        scheduledActivitiesConducted: scheduledActivities.length,
        scheduledInterested: activityTotalsResult.recordset[0]?.interested ?? 0,
        scheduledAttended: activityTotalsResult.recordset[0]?.attended ?? 0,
        events: [...contests, ...scheduledActivities].sort((a, b) => b.date.localeCompare(a.date)),
      },
    })
  } catch (error) {
    return apiErrorResponse(error, 'Admin reports request failed')
  }
}
