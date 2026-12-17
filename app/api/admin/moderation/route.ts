import { NextResponse, type NextRequest } from 'next/server'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse } from '@/lib/server/http'
import type { ModerationContentType, ModerationDecision, ModerationReport, ModerationPost } from '@/lib/student-activity-moderation'

type ReportRow = {
  id: number
  post_id: number
  title: string
  subtitle: string
  description: string
  has_poster: boolean
  registration_url: string | null
  activity_name?: string
  category?: 'sports' | 'cultural'
  post_type?: 'scheduled' | 'casual' | null
  starts_at?: Date | null
  venue?: string | null
  other_colleges_can_participate?: boolean | null
  author: string
  reporter: string
  reason: ModerationReport['reason']
  details: string
  status: ModerationReport['status']
  decision: ModerationDecision | null
  review_note: string | null
  reported_at: Date
  reviewed_at: Date | null
}

type ActivityPostRow = {
  id: number
  title: string
  activity_name: string
  category: 'sports' | 'cultural'
  description: string
  post_type: 'scheduled' | 'casual'
  starts_at: Date
  venue: string
  author: string
  created_at: Date
  report_count: number
  registration_url: string | null
  has_poster: boolean
  is_hidden: boolean
}

type EventPostRow = {
  id: number
  type: 'contest' | 'event'
  title: string
  other_colleges_can_participate: boolean
  author: string
  created_at: Date
  report_count: number
  registration_url: string | null
  has_poster: boolean
  is_hidden: boolean
}

type EventBranchRow = {
  post_id: number
  branch_code: string
}

function mapEventBranches(rows: EventBranchRow[]) {
  const branches = new Map<number, string[]>()
  for (const row of rows) {
    const current = branches.get(row.post_id) ?? []
    current.push(row.branch_code)
    branches.set(row.post_id, current)
  }
  return branches
}

function mapReports(
  rows: ReportRow[],
  contentType: ModerationContentType,
  eventBranches: Map<number, string[]>,
): ModerationReport[] {
  return rows.map((report) => ({
    id: `${contentType}-${report.id}`,
    postId: String(report.post_id),
    contentType,
    title: report.title,
    subtitle: report.subtitle,
    description: report.description,
    posterUrl: report.has_poster ? `/api/admin/moderation/posts/${contentType}/${report.post_id}/poster` : null,
    activityName: contentType === 'activity' ? report.activity_name ?? null : null,
    category: contentType === 'activity' ? report.category ?? null : null,
    registrationUrl: report.registration_url,
    postType: contentType === 'activity' ? report.post_type ?? null : null,
    startsAt: contentType === 'activity' ? report.starts_at?.toISOString() ?? null : null,
    venue: contentType === 'activity' ? report.venue ?? null : null,
    branchCodes: contentType === 'event' ? eventBranches.get(report.post_id) ?? [] : [],
    otherCollegesCanParticipate: contentType === 'event' && (report.other_colleges_can_participate ?? false),
    author: report.author,
    reporter: report.reporter,
    reason: report.reason,
    details: report.details,
    status: report.status,
    decision: report.decision,
    note: report.review_note,
    reportedAt: report.reported_at.toISOString(),
    reviewedAt: report.reviewed_at?.toISOString() ?? null,
  }))
}

function mapPosts(
  rows: Array<ActivityPostRow | EventPostRow>,
  contentType: ModerationContentType,
  eventBranches: Map<number, string[]>,
): ModerationPost[] {
  return rows.map((post) => ({
    id: `${contentType}-${post.id}`,
    postId: String(post.id),
    contentType,
    title: post.title,
    subtitle: 'activity_name' in post ? `${post.activity_name} · ${post.category}` : post.type,
    description: 'description' in post ? post.description : '',
    activityName: 'activity_name' in post ? post.activity_name : null,
    category: 'category' in post ? post.category : null,
    author: post.author,
    createdAt: post.created_at.toISOString(),
    reportCount: post.report_count,
    postType: 'post_type' in post ? post.post_type : null,
    startsAt: 'starts_at' in post ? post.starts_at.toISOString() : null,
    venue: 'venue' in post ? post.venue : null,
    branchCodes: contentType === 'event' ? eventBranches.get(post.id) ?? [] : [],
    otherCollegesCanParticipate: 'other_colleges_can_participate' in post ? post.other_colleges_can_participate : false,
    registrationUrl: post.registration_url,
    posterUrl: post.has_poster ? `/api/admin/moderation/posts/${contentType}/${post.id}/poster` : null,
    hidden: post.is_hidden,
  }))
}

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request)
    if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)

    const params = new URL(request.url).searchParams
    const view = params.get('view') ?? 'reports'
    if (!['reports', 'posts'].includes(view)) throw new ApiError('Invalid moderation view.', 400)
    const pool = await getPool()

    if (view === 'posts') {
      const [activities, events, branchRows] = await Promise.all([
        pool.request().query<ActivityPostRow>(`
          SELECT p.id, p.title, p.activity_name, p.category, p.description,
                 p.post_type, p.starts_at, p.venue,
                 LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))) AS author,
                 p.created_at,
                 (SELECT COUNT(*) FROM student_activity_reports r WHERE r.post_id = p.id) AS report_count,
                 p.registration_url,
                 CASE WHEN p.poster_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_poster,
                 p.is_hidden
          FROM student_activity_posts p
          INNER JOIN students s ON s.id = p.created_by_student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE p.is_hidden = 0
        `),
        pool.request().query<EventPostRow>(`
          SELECT p.id, p.type, p.title, p.other_colleges_can_participate,
                 LTRIM(RTRIM(CONCAT(u.first_name, ' ', u.last_name))) AS author,
                 p.created_at,
                 (SELECT COUNT(*) FROM student_contest_reports r WHERE r.post_id = p.id) AS report_count,
                 p.registration_url,
                 CASE WHEN p.poster_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_poster,
                 p.is_hidden
          FROM student_contest_posts p
          INNER JOIN students s ON s.id = p.created_by_student_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE p.is_hidden = 0
        `),
        pool.request().query<EventBranchRow>(`
          SELECT post_id, branch_code
          FROM student_contest_post_branches
          ORDER BY branch_code
        `),
      ])
      const eventBranches = mapEventBranches(branchRows.recordset)
      const posts = [
        ...mapPosts(activities.recordset, 'activity', eventBranches),
        ...mapPosts(events.recordset, 'event', eventBranches),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return NextResponse.json({ posts }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const status = params.get('status') ?? 'Pending'
    if (!['Pending', 'Resolved', 'All'].includes(status)) {
      throw new ApiError('Invalid moderation status filter.', 400)
    }
    const [activityReports, eventReports, branchRows] = await Promise.all([
      pool.request()
        .input('status', sql.VarChar(20), status)
        .query<ReportRow>(`
          SELECT r.id, r.post_id, p.title,
                 CONCAT(p.activity_name, ' · ', p.category) AS subtitle,
                 p.description, p.activity_name, p.category, p.registration_url,
                 p.post_type, p.starts_at, p.venue,
                 CASE WHEN p.poster_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_poster,
                 LTRIM(RTRIM(CONCAT(author.first_name, ' ', author.last_name))) AS author,
                 LTRIM(RTRIM(CONCAT(reporter.first_name, ' ', reporter.last_name))) AS reporter,
                 r.reason, r.details, r.status, r.decision, r.review_note,
                 r.reported_at, r.reviewed_at
          FROM student_activity_reports r
          INNER JOIN student_activity_posts p ON p.id = r.post_id
          INNER JOIN students author_student ON author_student.id = p.created_by_student_id
          INNER JOIN users author ON author.id = author_student.user_id
          INNER JOIN students reporter_student ON reporter_student.id = r.reporter_student_id
          INNER JOIN users reporter ON reporter.id = reporter_student.user_id
          WHERE @status = 'All' OR r.status = @status
        `),
      pool.request()
        .input('status', sql.VarChar(20), status)
        .query<ReportRow>(`
          SELECT r.id, r.post_id, p.title, p.type AS subtitle,
                 p.registration_url, p.other_colleges_can_participate,
                 CAST('' AS nvarchar(max)) AS description,
                 CASE WHEN p.poster_image IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS has_poster,
                 LTRIM(RTRIM(CONCAT(author.first_name, ' ', author.last_name))) AS author,
                 LTRIM(RTRIM(CONCAT(reporter.first_name, ' ', reporter.last_name))) AS reporter,
                 r.reason, r.details, r.status, r.decision, r.review_note,
                 r.reported_at, r.reviewed_at
          FROM student_contest_reports r
          INNER JOIN student_contest_posts p ON p.id = r.post_id
          INNER JOIN students author_student ON author_student.id = p.created_by_student_id
          INNER JOIN users author ON author.id = author_student.user_id
          INNER JOIN students reporter_student ON reporter_student.id = r.reporter_student_id
          INNER JOIN users reporter ON reporter.id = reporter_student.user_id
          WHERE @status = 'All' OR r.status = @status
        `),
      pool.request().query<EventBranchRow>(`
        SELECT post_id, branch_code
        FROM student_contest_post_branches
        ORDER BY branch_code
      `),
    ])
    const eventBranches = mapEventBranches(branchRows.recordset)
    const reports = [
      ...mapReports(activityReports.recordset, 'activity', eventBranches),
      ...mapReports(eventReports.recordset, 'event', eventBranches),
    ].sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))

    return NextResponse.json({ reports }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return apiErrorResponse(error, 'Admin moderation request failed')
  }
}
