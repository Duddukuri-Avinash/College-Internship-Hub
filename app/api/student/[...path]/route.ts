import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getAcademicOptions } from '@/lib/server/academic-options'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'
import { refreshRoadmaps } from '@/lib/server/roadmaps'
import type { Roadmap } from '@/lib/server/roadmaps'
import { getVerifications } from '@/lib/server/skill-verification'
import { postQuizRoute } from '@/lib/server/quiz-route'
import { readUpload, resolveUpload, uploadRoot } from '@/lib/server/uploads'
import { studentActivityInterestsSchema, type StudentActivityInterests } from '@/lib/student-activities'

const accountSchema = z.object({
  branch: z.string().trim().min(1).max(120),
  year: z.number().int().min(1).max(10),
  section: z.string().trim().min(1).max(10),
  cgpa: z.number().min(0).max(10).nullable().optional(),
  phone: z.string().max(30).optional().default(''),
  skills: z.array(z.string()).optional().default([]),
  languages: z.array(z.string()).optional().default([]),
  tools: z.array(z.string()).optional().default([]),
  certifications: z.array(z.string()).optional().default([]),
  linkedin: z.string().max(500).optional().default(''),
  github: z.string().max(500).optional().default(''),
  domain: z.string().max(150).optional().default(''),
  mode: z.string().max(40).optional().default(''),
  location: z.string().max(150).optional().default(''),
  dob: z.union([z.string().date(), z.literal(''), z.null()]).optional().refine(
    (value) => !value || value <= new Date().toISOString().slice(0, 10),
    'Date of birth cannot be in the future.',
  ),
  gender: z.string().max(20).optional(),
  address: z.string().max(1000).optional(),
  about: z.string().max(5000).optional(),
  activityInterests: studentActivityInterestsSchema.optional(),
  portfolioEducation: z.array(z.object({
    level: z.string().trim().min(1).max(120),
    institution: z.string().trim().min(1).max(200),
    period: z.string().trim().min(1).max(100),
    score: z.string().trim().min(1).max(100),
  })).max(20).optional(),
  portfolioProjects: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    summary: z.string().trim().max(3000),
    tech: z.array(z.string().trim().min(1).max(80)).max(30),
    url: z.string().trim().max(500).optional().default('').refine((value) => {
      if (!value) return true
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol)
      } catch {
        return false
      }
    }, 'Project links must be valid HTTP or HTTPS URLs.'),
  })).max(50).optional(),
  portfolioAchievements: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
}).passthrough()

const roadmapSchema = z.object({
  id: z.string().min(1).max(80),
  role: z.string().min(1).max(160),
  summary: z.string().max(500).optional().default(''),
  keywords: z.array(z.string()).max(30).optional().default([]),
  steps: z.array(z.object({
    skill: z.string().min(1).max(120),
    why: z.string().max(300).optional().default(''),
  })).min(1).max(100),
  marketRank: z.number().int().nullable().optional(),
})

const roadmapsSchema = z.object({ roadmaps: z.array(roadmapSchema).min(1).max(50) })
const roadmapProgressSchema = z.object({
  skill: z.string().trim().min(1).max(120),
  completed: z.boolean(),
})

const selfFoundInternshipSchema = z.object({
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(200),
  description: z.string().trim().min(20).max(10_000),
  skills: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
  eligibility: z.string().trim().max(1000).optional().default(''),
  location: z.string().trim().min(1).max(200),
  mode: z.enum(['On-site', 'Remote', 'Hybrid']),
  duration: z.string().trim().min(1).max(100),
  stipend: z.string().trim().max(10).regex(/^\d*$/).optional().default(''),
  stipendMax: z.string().trim().max(10).regex(/^\d*$/).optional().default(''),
  url: z.string().trim().min(1).max(500),
  deadline: z.string().date(),
  evidenceType: z.enum([
    'Offer letter',
    'Completion certificate',
    'Email from company',
    'Official job posting screenshot',
    'Application confirmation',
  ]),
})

type StudentRow = {
  id: number
  branch: string
  year: number
  section: string | null
  cgpa: number | null
  phone: string | null
  skills: string | string[] | null
  programming_languages: string | string[] | null
  tools: string | string[] | null
  certifications: string | string[] | null
  linked_in: string | null
  github: string | null
  preferred_domain: string | null
  preferred_mode: string | null
  preferred_location: string | null
  dob: Date | string | null
  gender: string | null
  address: string | null
  about: string | null
  portfolio_education: string | { level: string; institution: string; period: string; score: string }[] | null
  portfolio_projects: string | { title: string; summary: string; tech: string[]; url?: string }[] | null
  portfolio_achievements: string | string[] | null
  activity_interests: string | StudentActivityInterests | null
  roll_number: string
  email: string
  first_name: string
  last_name: string
  user_id: number
}

type DocumentRow = {
  id: number
  file_name: string
  storage_key: string | null
  mime_type: string | null
  file_size_bytes: number | null
  title: string
}

type CertificateDocumentRow = {
  id: number
  title: string
  file_name: string
  status: string
  created_at: Date
}

type StudentSubmissionRow = {
  department_id: number | null
}

type PublishedInternshipRow = {
  id: number
  company: string
  role: string
  source: string
  description: string | null
  eligibility: string | null
  mode: string
  location: string
  duration: string
  stipend: number | null
  stipend_max: number | null
  deadline: string | null
  skills: string | string[] | null
  branches: string | string[] | null
  years: string | number[] | null
  min_cgpa: number | null
  link: string | null
}

function arrayValue(value: string | string[] | null): string[] {
  if (Array.isArray(value)) return value
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    throw new Error('Stored student profile data is invalid.')
  }
}

function activityInterestsValue(value: StudentRow['activity_interests']): StudentActivityInterests {
  if (!value) return { categories: [], activityNames: [] }
  if (typeof value !== 'string') return studentActivityInterestsSchema.parse(value)
  try {
    return studentActivityInterestsSchema.parse(JSON.parse(value))
  } catch {
    throw new Error('Stored student activity interests are invalid.')
  }
}

function jsonObjectArray<T>(value: string | T[] | null, field: string): T[] {
  if (Array.isArray(value)) return value
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed as T[]
    throw new Error(`Stored ${field} data is invalid.`)
  } catch {
    throw new Error(`Stored ${field} data is invalid.`)
  }
}

function stringArrayValue(value: string | string[] | null, field: string): string[] {
  if (Array.isArray(value)) {
    if (!value.every((item) => typeof item === 'string')) throw new Error(`Stored internship ${field} data is invalid.`)
    return value
  }
  if (!value) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error(`Stored internship ${field} data is invalid.`)
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error(`Stored internship ${field} data is invalid.`)
  }
  return parsed
}

function numberArrayValue(value: string | number[] | null): number[] {
  if (Array.isArray(value)) {
    if (!value.every((item) => Number.isInteger(item))) throw new Error('Stored internship years data is invalid.')
    return value
  }
  if (!value) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('Stored internship years data is invalid.')
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => Number.isInteger(item))) {
    throw new Error('Stored internship years data is invalid.')
  }
  return parsed
}

function internshipMode(value: string): 'Remote' | 'On-site' | 'Hybrid' {
  if (value === 'Remote' || value === 'On-site' || value === 'Hybrid') return value
  throw new Error('Stored internship mode is invalid.')
}

function normalizeSkill(value: string) {
  return value.trim().toLowerCase().replace(/[\s._/-]+/g, '').replace(/c\+\+/g, 'cpp')
}

function calculateInternshipMatch(
  profile: {
    branch: string
    year: number
    skills: string[]
    languages: string[]
    tools: string[]
  },
  internship: {
    skills: string[]
    branches: string[]
    years: number[]
  },
) {
  const studentSkills = new Set([
    ...profile.skills,
    ...profile.languages,
    ...profile.tools,
  ].map(normalizeSkill))
  const requiredSkills = [...new Set(internship.skills.map(normalizeSkill).filter(Boolean))]
  const matchedSkills = requiredSkills.filter((skill) => studentSkills.has(skill))
  const missingSkills = internship.skills.filter((skill) => !studentSkills.has(normalizeSkill(skill)))
  const skillScore = requiredSkills.length ? (matchedSkills.length / requiredSkills.length) * 70 : 70

  const eligibilitySignals = [
    internship.branches.includes(profile.branch),
    internship.years.includes(profile.year),
  ]
  const eligibilityScore = eligibilitySignals.filter(Boolean).length / eligibilitySignals.length * 30
  const match = Math.round(skillScore + eligibilityScore)

  const matchReasons: string[] = []
  if (matchedSkills.length) {
    const matchingNames = internship.skills.filter((skill) => studentSkills.has(normalizeSkill(skill)))
    matchReasons.push(`Skills matched: ${matchingNames.join(', ')}`)
  }
  if (internship.branches.includes(profile.branch)) matchReasons.push(`Branch matches: ${profile.branch}`)
  if (internship.years.includes(profile.year)) matchReasons.push(`Year matches: ${profile.year}`)

  return { match, matchReasons, missingSkills }
}

function requireStudent(user: Awaited<ReturnType<typeof authenticate>>) {
  if (user.role !== 'student' || user.student_id === null) {
    throw new ApiError('Student access required.', 403)
  }
  return user.student_id
}

async function getRoadmapProgress(request: NextRequest) {
  const studentId = requireStudent(await authenticate(request))
  const pool = await getPool()
  const result = await pool.request()
    .input('studentId', sql.Int, studentId)
    .query<{ skill_name: string }>(`
      SELECT skill_name
      FROM student_roadmap_completions
      WHERE student_id = @studentId
    `)
  return NextResponse.json({ completedSkills: result.recordset.map((row) => row.skill_name) })
}

async function updateRoadmapProgress(request: NextRequest) {
  const studentId = requireStudent(await authenticate(request))
  const input = roadmapProgressSchema.parse(await readJson(request))
  const pool = await getPool()
  const query = pool.request()
    .input('studentId', sql.Int, studentId)
    .input('skillName', sql.NVarChar(120), input.skill)

  if (input.completed) {
    await query.query(`
      MERGE student_roadmap_completions WITH (HOLDLOCK) AS target
      USING (SELECT @studentId AS student_id, @skillName AS skill_name) AS source
        ON target.student_id = source.student_id AND target.skill_name = source.skill_name
      WHEN NOT MATCHED BY TARGET THEN
        INSERT (student_id, skill_name) VALUES (source.student_id, source.skill_name);
    `)
  } else {
    await query.query(`
      DELETE FROM student_roadmap_completions
      WHERE student_id = @studentId AND skill_name = @skillName
    `)
  }
  return NextResponse.json({ ok: true })
}

async function getPublishedInternships(request: NextRequest, requestedId?: string) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  let internshipId: number | null = null
  if (requestedId !== undefined) {
    internshipId = Number(requestedId)
    if (!Number.isSafeInteger(internshipId) || internshipId < 1) throw new ApiError('Internship not found.', 404)
  }

  const pool = await getPool()
  const profileResult = await pool.request()
    .input('studentId', sql.Int, studentId)
    .query<{ branch: string; year: number; skills: string | string[] | null; programming_languages: string | string[] | null; tools: string | string[] | null }>(`
      SELECT branch, year, skills, programming_languages, tools
      FROM students
      WHERE id = @studentId AND is_active = 1
    `)
  const profileRow = profileResult.recordset[0]
  if (!profileRow) throw new ApiError('Active student profile not found.', 404)
  const profile = {
    branch: profileRow.branch,
    year: profileRow.year,
    skills: arrayValue(profileRow.skills),
    languages: arrayValue(profileRow.programming_languages),
    tools: arrayValue(profileRow.tools),
  }

  const result = await pool.request()
    .input('internshipId', sql.Int, internshipId)
    .query<PublishedInternshipRow>(`
      SELECT i.id, i.company, i.role, i.source, i.description, i.eligibility, i.mode, i.location, i.duration,
             i.stipend, CONVERT(varchar(10), i.deadline, 23) AS deadline, i.skills, i.branches,
             i.stipend_max,
             i.years, i.min_cgpa, i.link
      FROM internships i
      WHERE i.is_active = 1 AND i.is_verified = 1
        AND (
          i.source = 'Self-Found'
          OR (
            i.source = 'College Opportunity'
            AND (i.publication_status = 'Active' OR i.publication_status IS NULL)
          )
        )
        AND i.deadline IS NOT NULL
        AND CONVERT(date, i.deadline) >= CONVERT(date, GETUTCDATE())
        AND (i.source <> 'Self-Found' OR NULLIF(LTRIM(RTRIM(i.link)), '') IS NOT NULL)
        AND (@internshipId IS NULL OR i.id = @internshipId)
      ORDER BY i.created_at DESC
    `)
  const internships = result.recordset.map((internship) => {
    if (!internship.deadline) throw new Error(`Published internship ${internship.id} has no application deadline.`)
    if (internship.source !== 'Self-Found' && internship.source !== 'College Opportunity') {
      throw new Error(`Published internship ${internship.id} has an invalid source.`)
    }
    const skills = stringArrayValue(internship.skills, 'skills')
    const branches = stringArrayValue(internship.branches, 'branches')
    const years = numberArrayValue(internship.years)
    const match = calculateInternshipMatch(profile, { skills, branches, years })
    return {
      id: String(internship.id),
      company: internship.company,
      role: internship.role,
      description: internship.description ?? '',
      eligibility: internship.eligibility ?? '',
      skills,
      duration: internship.duration,
      mode: internshipMode(internship.mode),
      location: internship.location === 'College campus' ? 'Location not specified' : internship.location,
      stipend: internship.stipend ?? 0,
      stipendMax: internship.stipend_max,
      deadline: internship.deadline,
      source: internship.source,
      branches,
      years,
      minCgpa: 0,
      match: match.match,
      matchReasons: match.matchReasons,
      missingSkills: match.missingSkills,
      link: internship.link,
    }
  })
  return internships.filter((internship) => internship.source === 'Self-Found'
    || (internship.branches.includes(profile.branch)
      && internship.years.includes(profile.year)))
}

async function getAccount(request: NextRequest) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  const pool = await getPool()
  const result = await pool
    .request()
    .input('studentId', sql.Int, studentId)
    .query<StudentRow>(`
      SELECT s.id, s.user_id, s.roll_number, s.branch, s.year, s.section, s.cgpa, s.phone,
             s.skills, s.programming_languages, s.tools, s.certifications, s.linked_in, s.github,
             s.preferred_domain, s.preferred_mode, s.preferred_location, s.dob, s.gender, s.address,
             s.about, s.portfolio_education, s.portfolio_projects,
             s.portfolio_achievements, s.activity_interests,
             u.email, u.first_name, u.last_name
      FROM students s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.id = @studentId
    `)
  const student = result.recordset[0]
  if (!student) throw new ApiError('Student account details were not found.', 404)

  const resumeResult = await pool
    .request()
    .input('studentId', sql.Int, studentId)
    .query<DocumentRow>(`
      SELECT TOP (1) id, file_name, storage_key, mime_type, file_size_bytes, title
      FROM documents
      WHERE student_id = @studentId AND document_type = 'resume'
      ORDER BY created_at DESC
    `)
  const resume = resumeResult.recordset[0]
  const [mentorResult, internshipResult, certificateResult] = await Promise.all([
    pool.request()
      .input('studentId', sql.Int, studentId)
      .query<{ first_name: string; last_name: string; designation: string | null }>(`
        SELECT fu.first_name, fu.last_name, f.designation
        FROM students s
        LEFT JOIN faculty f ON f.id = s.mentor_id
        LEFT JOIN users fu ON fu.id = f.user_id
        WHERE s.id = @studentId
      `),
    pool.request()
      .input('studentId', sql.Int, studentId)
      .query<{ id: number; company: string; role: string; duration: string; status: string; offer_status: string | null; certificate_status: string | null }>(`
        SELECT i.id, i.company, i.role, i.duration, a.status,
               MAX(CASE WHEN d.document_type = 'offer_letter' THEN d.status END) AS offer_status,
               MAX(CASE WHEN d.document_type = 'certificate' THEN d.status END) AS certificate_status
        FROM internship_applications a
        INNER JOIN internships i ON i.id = a.internship_id
        LEFT JOIN documents d ON d.internship_id = i.id AND d.student_id = @studentId
        WHERE a.student_id = @studentId
        GROUP BY i.id, i.company, i.role, i.duration, a.status
      `),
    pool.request()
      .input('studentId', sql.Int, studentId)
      .query<CertificateDocumentRow>(`
        SELECT TOP (10) id, title, file_name, status, created_at
        FROM documents
        WHERE student_id = @studentId AND document_type = 'certificate'
        ORDER BY created_at DESC
      `),
  ])
  const mentor = mentorResult.recordset[0]
  const mentorName = mentor?.first_name
    ? `${mentor.first_name} ${mentor.last_name}`.trim()
    : 'Not assigned'
  const internshipStatus = (value: string | null) => ({
    pending: 'Pending',
    verified: 'Verified',
    approved: 'Verified',
    rejected: 'Rejected',
    additional_proof_required: 'Additional Proof Required',
  } as Record<string, string>)[value?.trim().toLowerCase() ?? ''] ?? 'Pending'
  return NextResponse.json({
    account: {
      fullName: `${student.first_name} ${student.last_name}`.trim(),
      email: student.email,
      rollNumber: student.roll_number,
      phone: student.phone ?? '',
      branch: student.branch,
      year: student.year,
      section: student.section ?? 'Unassigned',
      cgpa: student.cgpa,
      skills: arrayValue(student.skills),
      languages: arrayValue(student.programming_languages),
      tools: arrayValue(student.tools),
      certifications: arrayValue(student.certifications),
      linkedin: student.linked_in ?? '',
      github: student.github ?? '',
      domain: student.preferred_domain ?? '',
      mode: student.preferred_mode ?? '',
      location: student.preferred_location ?? '',
      dob: typeof student.dob === 'string'
        ? student.dob.slice(0, 10)
        : student.dob?.toISOString().slice(0, 10) ?? '',
      gender: student.gender ?? '',
      address: student.address ?? '',
      about: student.about ?? '',
      activityInterests: activityInterestsValue(student.activity_interests),
      portfolioEducation: jsonObjectArray<{ level: string; institution: string; period: string; score: string }>(student.portfolio_education, 'education portfolio'),
      portfolioProjects: jsonObjectArray<{ title: string; summary: string; tech: string[]; url?: string }>(student.portfolio_projects, 'project portfolio')
        .map((project) => ({ ...project, url: project.url ?? '' })),
      portfolioAchievements: arrayValue(student.portfolio_achievements),
      mentor: mentorName,
      internships: internshipResult.recordset.map((item) => ({
        id: String(item.id),
        company: item.company,
        role: item.role,
        period: item.duration,
        status: item.status,
        offerStatus: internshipStatus(item.offer_status),
        certificateStatus: item.certificate_status ? internshipStatus(item.certificate_status) : null,
      })),
      certificates: certificateResult.recordset.map((item) => ({
        id: String(item.id),
        title: item.title,
        fileName: item.file_name,
        status: internshipStatus(item.status),
        createdAt: item.created_at.toISOString(),
      })),
      resume: resume ? {
        id: String(resume.id),
        fileName: resume.file_name,
        storagePath: resume.storage_key ?? '',
        mimeType: resume.mime_type ?? 'application/octet-stream',
        sizeBytes: resume.file_size_bytes ?? 0,
      } : null,
    },
  })
}

async function updateAccount(request: NextRequest) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  const input = accountSchema.parse(await readJson(request))
  const pool = await getPool()
  const currentResult = await pool.request()
    .input('studentId', sql.Int, studentId)
    .query<{ branch: string; year: number; section: string | null }>(`
      SELECT branch, year, section
      FROM students
      WHERE id = @studentId
    `)
  const current = currentResult.recordset[0]
  if (!current) throw new ApiError('Student record not found.', 404)
  const { branches, sections } = await getAcademicOptions()
  const unchangedAcademicGroup = current.branch === input.branch
    && current.year === input.year
    && (current.section ?? '') === input.section
  if (!unchangedAcademicGroup && !branches.some((branch) => branch.code === input.branch)) {
    throw new ApiError('Select an active college branch.', 422)
  }
  if (!unchangedAcademicGroup && !sections.some((section) => section.branch === input.branch && section.year === input.year && section.name === input.section)) {
    throw new ApiError('Select an available section for your branch and year.', 422)
  }
  await pool
    .request()
    .input('studentId', sql.Int, studentId)
    .input('branch', sql.VarChar(120), input.branch)
    .input('year', sql.Int, input.year)
    .input('section', sql.VarChar(10), input.section)
    .input('cgpa', sql.Float, input.cgpa ?? null)
    .input('phone', sql.VarChar(30), input.phone.trim() || null)
    .input('skills', sql.NVarChar(sql.MAX), JSON.stringify(input.skills))
    .input('languages', sql.NVarChar(sql.MAX), JSON.stringify(input.languages))
    .input('tools', sql.NVarChar(sql.MAX), JSON.stringify(input.tools))
    .input('certifications', sql.NVarChar(sql.MAX), JSON.stringify(input.certifications))
    .input('linkedin', sql.VarChar(500), input.linkedin.trim() || null)
    .input('github', sql.VarChar(500), input.github.trim() || null)
    .input('domain', sql.VarChar(150), input.domain.trim() || null)
    .input('mode', sql.VarChar(40), input.mode.trim() || null)
    .input('location', sql.VarChar(150), input.location.trim() || null)
    .input('dob', sql.Date, input.dob || null)
    .input('dobProvided', sql.Bit, input.dob !== undefined)
    .input('gender', sql.VarChar(20), input.gender?.trim() || null)
    .input('genderProvided', sql.Bit, input.gender !== undefined)
    .input('address', sql.NVarChar(1000), input.address?.trim() || null)
    .input('addressProvided', sql.Bit, input.address !== undefined)
    .input('about', sql.NVarChar(sql.MAX), input.about?.trim() || null)
    .input('aboutProvided', sql.Bit, input.about !== undefined)
    .input('activityInterests', sql.NVarChar(sql.MAX), input.activityInterests ? JSON.stringify(input.activityInterests) : null)
    .input('activityInterestsProvided', sql.Bit, input.activityInterests !== undefined)
    .input('portfolioEducation', sql.NVarChar(sql.MAX), JSON.stringify(input.portfolioEducation ?? []))
    .input('educationProvided', sql.Bit, input.portfolioEducation !== undefined)
    .input('portfolioProjects', sql.NVarChar(sql.MAX), JSON.stringify(input.portfolioProjects ?? []))
    .input('projectsProvided', sql.Bit, input.portfolioProjects !== undefined)
    .input('portfolioAchievements', sql.NVarChar(sql.MAX), JSON.stringify(input.portfolioAchievements ?? []))
    .input('achievementsProvided', sql.Bit, input.portfolioAchievements !== undefined)
    .query(`
      UPDATE students
      SET branch = @branch, year = @year, section = @section, cgpa = @cgpa, phone = @phone,
          skills = @skills, programming_languages = @languages, tools = @tools, certifications = @certifications,
          linked_in = @linkedin, github = @github, preferred_domain = @domain, preferred_mode = @mode,
          preferred_location = @location,
          dob = CASE WHEN @dobProvided = 1 THEN @dob ELSE dob END,
          gender = CASE WHEN @genderProvided = 1 THEN @gender ELSE gender END,
          address = CASE WHEN @addressProvided = 1 THEN @address ELSE address END,
          about = CASE WHEN @aboutProvided = 1 THEN @about ELSE about END,
          activity_interests = CASE WHEN @activityInterestsProvided = 1 THEN @activityInterests ELSE activity_interests END,
          portfolio_education = CASE WHEN @educationProvided = 1 THEN @portfolioEducation ELSE portfolio_education END,
          portfolio_projects = CASE WHEN @projectsProvided = 1 THEN @portfolioProjects ELSE portfolio_projects END,
          portfolio_achievements = CASE WHEN @achievementsProvided = 1 THEN @portfolioAchievements ELSE portfolio_achievements END,
          updated_at = GETUTCDATE()
      WHERE id = @studentId
    `)
  return NextResponse.json({ status: 'updated' })
}

function formString(form: FormData, key: string): string {
  const value = form.get(key)
  if (typeof value !== 'string') throw new ApiError(`The ${key} field is required.`, 422)
  return value
}

async function notifyFacultyReviewers(
  pool: Awaited<ReturnType<typeof getPool>>,
  studentId: number,
  documentId: number,
  documentType: string,
) {
  const studentResult = await pool.request()
    .input('studentId', sql.Int, studentId)
    .query<{
      first_name: string
      last_name: string
      roll_number: string
      section: string | null
      year: number
    }>(`
      SELECT u.first_name, u.last_name, s.roll_number, s.section, s.year
      FROM students s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.id = @studentId
    `)
  const student = studentResult.recordset[0]

  let reviewers: { recordset: { id: number }[] }
  try {
    reviewers = await pool.request()
      .input('studentId', sql.Int, studentId)
      .query<{ id: number }>(`
        SELECT DISTINCT u.id
        FROM students s
        INNER JOIN faculty f ON f.is_active = 1 AND f.is_verified = 1
        INNER JOIN users u ON u.id = f.user_id
        LEFT JOIN departments d ON d.id = f.department_id
        WHERE s.id = @studentId AND u.is_active = 1
          AND (f.department_id = s.department_id OR s.branch = d.code)
      `)
  } catch (error) {
    console.error(`Unable to find faculty reviewers for document ${documentId}:`, error)
    return
  }
  const reviewerIds = reviewers.recordset.map((reviewer) => reviewer.id)
  if (!reviewerIds.length) {
    console.warn(`No active, verified faculty are assigned to review student ${studentId}'s document ${documentId}.`)
    return
  }

  const studentName = student ? `${student.first_name} ${student.last_name}`.trim() : 'Unknown student'
  const rollNumber = student?.roll_number ?? 'N/A'
  const section = student?.section?.trim() || 'N/A'
  const year = student?.year?.toString() ?? 'N/A'

  const delivery = await notify({
    userIds: reviewerIds,
    type: 'verification',
    category: 'experiences',
    title: 'New submission waiting for verification',
    message: `${studentName} (Roll No: ${rollNumber}, Section: ${section}, Year: ${year}) submitted ${documentType.replaceAll('_', ' ')} documentation for review.`,
    link: '/notifications',
    dedupeKey: `document-submitted:${documentId}`,
    sendEmail: true,
  })
  if (!delivery.inAppSaved && !delivery.emailsSent && !delivery.emailsFailed) {
    console.warn(`No notification channel is enabled for reviewers of document ${documentId}.`)
  }
}

async function submitSelfFoundInternship(request: NextRequest) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  const form = await request.formData()
  const evidence = form.get('evidence')
  if (!(evidence instanceof File) || evidence.size === 0) {
    throw new ApiError('Upload evidence for this internship.', 422)
  }

  let skills: unknown
  try {
    skills = JSON.parse(formString(form, 'skills'))
  } catch (error) {
    if (error instanceof SyntaxError) throw new ApiError('The skills field is invalid.', 422)
    throw error
  }

  const input = selfFoundInternshipSchema.parse({
    company: formString(form, 'company'),
    role: formString(form, 'role'),
    description: formString(form, 'description'),
    skills,
    eligibility: formString(form, 'eligibility'),
    location: formString(form, 'location'),
    mode: formString(form, 'mode'),
    duration: formString(form, 'duration'),
    stipend: formString(form, 'stipend'),
    stipendMax: formString(form, 'stipendMax'),
    url: formString(form, 'url'),
    deadline: formString(form, 'deadline'),
    evidenceType: formString(form, 'evidenceType'),
  })

  if (input.url) {
    let url: URL
    try {
      url = new URL(input.url)
    } catch {
      throw new ApiError('Enter a valid application URL.', 422)
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ApiError('Application URLs must use HTTP or HTTPS.', 422)
    }
  }

  const stipend = input.stipend ? Number(input.stipend) : null
  if (stipend !== null && (!Number.isSafeInteger(stipend) || stipend > 2_147_483_647)) {
    throw new ApiError('Enter a valid stipend amount.', 422)
  }
  const stipendMax = input.stipendMax ? Number(input.stipendMax) : null
  if (stipendMax !== null && (!Number.isSafeInteger(stipendMax) || stipendMax > 2_147_483_647)) {
    throw new ApiError('Enter a valid maximum stipend amount.', 422)
  }
  if (stipendMax !== null && stipend === null) {
    throw new ApiError('Enter the minimum stipend before its maximum.', 422)
  }
  if (stipendMax !== null && stipend !== null && stipendMax < stipend) {
    throw new ApiError('Maximum stipend must be at least the minimum stipend.', 422)
  }

  const pool = await getPool()
  const studentResult = await pool
    .request()
    .input('studentId', sql.Int, studentId)
    .query<StudentSubmissionRow>('SELECT department_id FROM students WHERE id = @studentId')
  const student = studentResult.recordset[0]
  if (!student) throw new ApiError('Student account details were not found.', 404)

  const safeName = path.basename(evidence.name.replaceAll('\\', '/')).slice(0, 255)
  const extension = path.extname(safeName).toLowerCase()
  const mimeTypes: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
  }
  const mimeType = mimeTypes[extension]
  const uploadedMimeType = evidence.type.toLowerCase()
  if (
    !mimeType
    || (uploadedMimeType && uploadedMimeType !== 'application/octet-stream' && uploadedMimeType !== mimeType)
  ) {
    throw new ApiError('Evidence must be a PDF, JPG, or PNG file.', 422)
  }

  const maxSizeMb = Number.parseInt(process.env.MAX_UPLOAD_SIZE_MB ?? '5', 10)
  if (!Number.isSafeInteger(maxSizeMb) || maxSizeMb < 1) {
    throw new Error('MAX_UPLOAD_SIZE_MB must be a positive integer.')
  }
  if (evidence.size > maxSizeMb * 1024 * 1024) {
    throw new ApiError('The evidence file exceeds the upload size limit.', 413)
  }

  const storageKey = `${user.id}/${randomUUID()}-${safeName}`
  const target = resolveUpload(storageKey)
  if (!target) throw new ApiError('Invalid upload path.', 400)

  try {
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, Buffer.from(await evidence.arrayBuffer()), { flag: 'wx' })
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    let internshipId: number
    let evidenceDocumentId: number
    let evidenceDocumentType: string
    try {
      const internshipResult = await transaction
        .request()
        .input('studentId', sql.Int, studentId)
        .input('departmentId', sql.Int, student.department_id)
        .input('company', sql.VarChar(200), input.company)
        .input('role', sql.VarChar(200), input.role)
        .input('description', sql.NVarChar(sql.MAX), input.description)
        .input('eligibility', sql.NVarChar(sql.MAX), input.eligibility.trim() || null)
        .input('mode', sql.VarChar(30), input.mode)
        .input('location', sql.VarChar(200), input.location)
        .input('duration', sql.VarChar(100), input.duration)
        .input('stipend', sql.Int, stipend)
        .input('stipendMax', sql.Int, stipendMax)
        .input('deadline', sql.DateTime, new Date(`${input.deadline}T00:00:00.000Z`))
        .input('skills', sql.NVarChar(sql.MAX), JSON.stringify([...new Set(input.skills)]))
        .input('link', sql.VarChar(500), input.url || null)
        .query<{ id: number }>(`
          INSERT INTO internships (
            department_id, created_by_student_id, company, role, description, eligibility, source,
            mode, location, duration, stipend, stipend_max, deadline, skills, branches, years, link,
            is_active, is_verified, created_at
          )
          OUTPUT INSERTED.id
          VALUES (
            @departmentId, @studentId, @company, @role, @description, @eligibility, 'Self-Found',
            @mode, @location, @duration, @stipend, @stipendMax, @deadline, @skills, N'[]', N'[]', @link,
            0, 0, GETUTCDATE()
          )
        `)
      internshipId = internshipResult.recordset[0].id

      evidenceDocumentType = input.evidenceType === 'Offer letter'
        ? 'offer_letter'
        : input.evidenceType === 'Completion certificate'
          ? 'certificate'
          : 'other'
      const evidenceResult = await transaction
        .request()
        .input('studentId', sql.Int, studentId)
        .input('internshipId', sql.Int, internshipId)
        .input('documentType', sql.VarChar(60), evidenceDocumentType)
        .input('title', sql.VarChar(200), `${input.company} - ${input.role}`.slice(0, 200))
        .input('fileName', sql.VarChar(255), safeName)
        .input('storageKey', sql.VarChar(500), storageKey)
        .input('mimeType', sql.VarChar(100), mimeType)
        .input('fileSize', sql.Int, evidence.size)
        .input('uploadedBy', sql.VarChar(80), String(user.id))
        .query<{ id: number }>(`
          INSERT INTO documents (
            student_id, internship_id, document_type, title, file_name, storage_key,
            mime_type, file_size_bytes, status, uploaded_by, created_at
          )
          OUTPUT INSERTED.id
          VALUES (
            @studentId, @internshipId, @documentType, @title, @fileName, @storageKey,
            @mimeType, @fileSize, 'pending', @uploadedBy, GETUTCDATE()
          )
        `)
      evidenceDocumentId = evidenceResult.recordset[0].id
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }

    await notifyFacultyReviewers(pool, studentId, evidenceDocumentId, evidenceDocumentType)
    return NextResponse.json({
      reference: `SF-${internshipId.toString().padStart(6, '0')}`,
      submittedAt: new Date().toISOString(),
    }, { status: 201 })
  } catch (error) {
    await rm(target, { force: true })
    throw error
  }
}

async function uploadDocument(request: NextRequest, kind: string) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  if (!['resume', 'offer_letter', 'certificate', 'other'].includes(kind)) {
    throw new ApiError('Unsupported document type.', 422)
  }
  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) throw new ApiError('A file is required.', 422)

  const maxSizeMb = Number.parseInt(process.env.MAX_UPLOAD_SIZE_MB ?? '5', 10)
  if (!Number.isSafeInteger(maxSizeMb) || maxSizeMb < 1) throw new Error('MAX_UPLOAD_SIZE_MB must be a positive integer.')
  const maxSize = maxSizeMb * 1024 * 1024
  if (file.size > maxSize) throw new ApiError('The file exceeds the upload size limit.', 413)
  const fileContents = Buffer.from(await file.arrayBuffer())
  const safeName = path.basename((file.name || 'upload.bin').replaceAll('\\', '/')).slice(0, 255)
  const storageKey = `${user.id}/${randomUUID()}-${safeName}`
  const root = uploadRoot()
  const target = resolveUpload(storageKey)
  if (!target) throw new ApiError('Invalid upload path.', 400)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, fileContents, { flag: 'wx' })

  try {
    const pool = await getPool()
    const result = await pool
      .request()
      .input('studentId', sql.Int, studentId)
      .input('kind', sql.VarChar(60), kind)
      .input('title', sql.VarChar(200), file.name.slice(0, 200))
      .input('fileName', sql.VarChar(255), safeName)
      .input('storageKey', sql.VarChar(500), storageKey)
      .input('mimeType', sql.VarChar(100), file.type || null)
      .input('fileSize', sql.Int, file.size)
      .input('status', sql.VarChar(60), 'pending')
      .input('uploadedBy', sql.VarChar(80), String(user.id))
      .query<{ id: number }>(`
        INSERT INTO documents (student_id, document_type, title, file_name, storage_key, mime_type, file_size_bytes, status, uploaded_by, created_at)
        OUTPUT INSERTED.id
        VALUES (@studentId, @kind, @title, @fileName, @storageKey, @mimeType, @fileSize, @status, @uploadedBy, GETUTCDATE())
      `)
    if (kind !== 'resume') {
      await notifyFacultyReviewers(pool, studentId, result.recordset[0].id, kind)
    }
    return NextResponse.json({
      document: {
        id: String(result.recordset[0].id),
        title: file.name,
        fileName: safeName,
        storagePath: storageKey,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      },
    })
  } catch (error) {
    await rm(target, { force: true })
    throw error
  }
}

async function downloadDocument(request: NextRequest, documentId: string) {
  const user = await authenticate(request)
  const studentId = requireStudent(user)
  const id = Number(documentId)
  if (!Number.isSafeInteger(id) || id < 1) throw new ApiError('Document not found.', 404)
  const pool = await getPool()
  const result = await pool
    .request()
    .input('documentId', sql.Int, id)
    .input('studentId', sql.Int, studentId)
    .query<DocumentRow>(`
      SELECT id, file_name, storage_key, mime_type, file_size_bytes, title
      FROM documents
      WHERE id = @documentId AND student_id = @studentId
    `)
  const document = result.recordset[0]
  if (!document?.storage_key) throw new ApiError('Document not found.', 404)
  const contents = await readUpload(document.storage_key)
  if (!contents) throw new ApiError('Document file is not available.', 404)
  return new NextResponse(contents, {
    headers: {
      'content-type': document.mime_type ?? 'application/octet-stream',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(document.file_name)}`,
    },
  })
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path: routePath } = await context.params
    if (routePath.length === 1 && routePath[0] === 'me') return await getAccount(request)
    if (routePath.length === 1 && routePath[0] === 'roadmap-progress') return await getRoadmapProgress(request)
    if (routePath.length === 1 && routePath[0] === 'internships') {
      return NextResponse.json({ internships: await getPublishedInternships(request) })
    }
    if (routePath.length === 2 && routePath[0] === 'internships') {
      const internships = await getPublishedInternships(request, routePath[1])
      const internship = internships[0]
      if (!internship) throw new ApiError('Internship not found.', 404)
      return NextResponse.json({ internship })
    }
    if (routePath.length === 1 && routePath[0] === 'verifications') {
      return NextResponse.json(await getVerifications(await authenticate(request)))
    }
    if (routePath.length === 3 && routePath[0] === 'documents' && routePath[2] === 'download') {
      return await downloadDocument(request, routePath[1])
    }
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid student account details.' }, { status: 422 })
    return apiErrorResponse(error, 'Next.js student request failed')
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  let routePath: string[] = []
  try {
    ({ path: routePath } = await context.params)
    if (routePath.length === 1 && routePath[0] === 'me') return await updateAccount(request)
    if (routePath.length === 1 && routePath[0] === 'roadmap-progress') return await updateRoadmapProgress(request)
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      const message = routePath[0] === 'roadmap-progress' ? 'Invalid roadmap progress.' : 'Invalid student account details.'
      return NextResponse.json({ error: message }, { status: 422 })
    }
    return apiErrorResponse(error, 'Next.js student update failed')
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path: routePath } = await context.params
  if (routePath[0] === 'quiz') return postQuizRoute(request, routePath)
  try {
    if (routePath.length === 3 && routePath[0] === 'me' && routePath[1] === 'internships' && routePath[2] === 'self-found') {
      return await submitSelfFoundInternship(request)
    }
    if (routePath.length === 3 && routePath[0] === 'me' && routePath[1] === 'documents') {
      return await uploadDocument(request, routePath[2])
    }
    if (routePath.length === 2 && routePath[0] === 'roadmaps' && routePath[1] === 'monthly') {
      const input = roadmapsSchema.parse(await readJson(request))
      return NextResponse.json(await refreshRoadmaps(await authenticate(request), input.roadmaps))
    }
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid student request.' }, { status: 422 })
    return apiErrorResponse(error, 'Next.js student request failed')
  }
}

