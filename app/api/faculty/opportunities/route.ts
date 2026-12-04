import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { branchCodes } from '@/lib/branches'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'
import { notify } from '@/lib/server/notifications'

const branchCodeSet = new Set<string>(branchCodes)

const opportunityFields = {
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(200),
  duration: z.string().trim().max(100).default(''),
  mode: z.enum(['Remote', 'On-site', 'Hybrid']).default('On-site'),
  location: z.string().trim().max(200).default(''),
  stipend: z.string().trim().max(10).regex(/^\d*$/).default(''),
  stipendMax: z.string().trim().max(10).regex(/^\d*$/).default(''),
  deadline: z.union([z.string().date(), z.literal('')]).default(''),
  skills: z.string().trim().max(2000).default(''),
  description: z.string().trim().max(10_000).default(''),
  link: z.string().trim().max(500).refine(
    (value) => !value || /^https?:\/\/\S+\.\S+/.test(value),
    'Enter a valid application URL.',
  ).default(''),
  branches: z.array(z.string().trim().min(1).max(20)).max(branchCodes.length).default([]),
  years: z.array(z.number().int().min(1).max(4)).max(4).default([]),
  minCgpa: z.number().min(0).max(10).default(7),
  status: z.enum(['Draft', 'Active', 'Closed']),
}

const opportunityBaseSchema = z.object(opportunityFields)
type OpportunityInput = z.infer<typeof opportunityBaseSchema>

function validateOpportunity(input: OpportunityInput, context: z.RefinementCtx) {
  if (input.branches.some((branch) => !branchCodeSet.has(branch))) {
    context.addIssue({ code: 'custom', path: ['branches'], message: 'Select valid branches.' })
  }
  if (input.stipend && Number(input.stipend) > 2_147_483_647) {
    context.addIssue({ code: 'custom', path: ['stipend'], message: 'Stipend is too large.' })
  }
  if (input.stipendMax && Number(input.stipendMax) > 2_147_483_647) {
    context.addIssue({ code: 'custom', path: ['stipendMax'], message: 'Maximum stipend is too large.' })
  }
  if (input.stipendMax && !input.stipend) {
    context.addIssue({ code: 'custom', path: ['stipendMax'], message: 'Enter the minimum stipend first.' })
  } else if (input.stipend && input.stipendMax && Number(input.stipendMax) < Number(input.stipend)) {
    context.addIssue({ code: 'custom', path: ['stipendMax'], message: 'Maximum stipend must be at least the minimum.' })
  }
  if (input.status !== 'Active') return
  if (!input.duration) {
    context.addIssue({ code: 'custom', path: ['duration'], message: 'Duration is required.' })
  }
  if (!input.location) {
    context.addIssue({ code: 'custom', path: ['location'], message: 'Location is required.' })
  }
  if (!input.deadline) {
    context.addIssue({ code: 'custom', path: ['deadline'], message: 'Choose an application deadline.' })
  } else if (input.deadline < new Date().toISOString().slice(0, 10)) {
    context.addIssue({ code: 'custom', path: ['deadline'], message: 'The deadline must be today or later.' })
  }
  if (!input.branches.length) {
    context.addIssue({ code: 'custom', path: ['branches'], message: 'Select at least one branch.' })
  }
  if (!input.years.length) {
    context.addIssue({ code: 'custom', path: ['years'], message: 'Select at least one year.' })
  }
}

const createOpportunitySchema = opportunityBaseSchema.superRefine(validateOpportunity)
const updateOpportunitySchema = opportunityBaseSchema
  .extend({ id: z.string().regex(/^[1-9]\d*$/, 'Invalid opportunity id.') })
  .superRefine(validateOpportunity)
const eligibilityQuerySchema = z.object({
  branches: z.array(z.string()).max(branchCodes.length),
  years: z.array(z.coerce.number().int().min(1).max(4)).max(4),
  minCgpa: z.coerce.number().min(0).max(10).default(7),
}).superRefine((input, context) => {
  if (input.branches.some((branch) => !branchCodeSet.has(branch))) {
    context.addIssue({ code: 'custom', path: ['branches'], message: 'Select valid branches.' })
  }
})

type EligibleStudent = { id: number }
type OpportunityRow = {
  id: number
  company: string
  role: string
  description: string | null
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
  is_active: boolean
  publication_status: string | null
  created_at: Date
}

function requireVerifiedFaculty(user: Awaited<ReturnType<typeof authenticate>>) {
  if (user.role !== 'faculty' || user.faculty_id === null || !user.faculty_verified) {
    throw new ApiError('Verified faculty access required.', 403)
  }
  if (user.department_id === null || !user.department_code) {
    throw new ApiError('Your faculty profile needs a department before opportunities can be posted.', 422)
  }
  return { facultyId: user.faculty_id, departmentId: user.department_id }
}

function branchParameters(request: ReturnType<Awaited<ReturnType<typeof getPool>>['request']>, branches: string[]) {
  return branches.map((branch, index) => {
    const name = `branch${index}`
    request.input(name, sql.VarChar(20), branch)
    return `@${name}`
  })
}

function yearParameters(request: ReturnType<Awaited<ReturnType<typeof getPool>>['request']>, years: number[]) {
  return years.map((year, index) => {
    const name = `year${index}`
    request.input(name, sql.Int, year)
    return `@${name}`
  })
}

async function findEligibleStudents(
  pool: Awaited<ReturnType<typeof getPool>>,
  input: Pick<OpportunityInput, 'branches' | 'years' | 'minCgpa'>,
): Promise<number[]> {
  if (!input.branches.length || !input.years.length) return []

  const request = pool.request().input('minCgpa', sql.Float, input.minCgpa)
  const branchParametersList = branchParameters(request, input.branches)
  const yearParametersList = yearParameters(request, input.years)
  const result = await request.query<EligibleStudent>(`
    SELECT DISTINCT u.id
    FROM students s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.is_active = 1 AND u.is_active = 1 AND u.role = 'student'
      AND s.branch IN (${branchParametersList.join(', ')})
      AND s.year IN (${yearParametersList.join(', ')})
      AND s.cgpa >= @minCgpa
  `)
  return result.recordset.map((student) => student.id)
}

function skillList(value: string) {
  return [...new Set(value.split(',').map((skill) => skill.trim()).filter(Boolean))]
    .slice(0, 50)
}

function sameValues<T extends string | number>(left: T[], right: T[]) {
  const first = [...new Set(left)].sort()
  const second = [...new Set(right)].sort()
  return first.length === second.length && first.every((value, index) => value === second[index])
}

function eligibilityText(input: OpportunityInput) {
  return `Branches: ${input.branches.join(', ')}; Years: ${input.years.join(', ')}; Minimum CGPA: ${input.minCgpa}`
}

function toClientOpportunity(
  id: number,
  input: OpportunityInput,
  eligible: number,
  createdAt: Date,
  interested: string[] = [],
) {
  return {
    id: String(id),
    company: input.company,
    role: input.role,
    duration: input.duration,
    mode: input.mode,
    location: input.location,
    stipend: input.stipend,
    stipendMax: input.stipendMax,
    deadline: input.deadline,
    skills: input.skills,
    description: input.description,
    link: input.link,
    branches: input.branches,
    years: input.years,
    minCgpa: input.minCgpa,
    status: input.status,
    eligible,
    interested,
    postedOn: createdAt.toISOString().slice(0, 10),
  }
}

async function saveOpportunity(
  pool: Awaited<ReturnType<typeof getPool>>,
  facultyId: number,
  departmentId: number,
  input: OpportunityInput,
  id?: number,
) {
  const active = input.status === 'Active'
  const deadline = input.deadline ? new Date(`${input.deadline}T23:59:59.999Z`) : null
  const stipend = input.stipend ? Number(input.stipend) : null
  const stipendMax = input.stipendMax ? Number(input.stipendMax) : null
  const skills = JSON.stringify(skillList(input.skills))
  const branches = JSON.stringify([...new Set(input.branches)])
  const years = JSON.stringify([...new Set(input.years)])
  const eligibility = eligibilityText(input)
  const request = pool.request()
    .input('facultyId', sql.Int, facultyId)
    .input('departmentId', sql.Int, departmentId)
    .input('company', sql.VarChar(200), input.company)
    .input('role', sql.VarChar(200), input.role)
    .input('description', sql.NVarChar(sql.MAX), input.description || null)
    .input('eligibility', sql.NVarChar(sql.MAX), eligibility)
    .input('mode', sql.VarChar(30), input.mode)
    .input('location', sql.VarChar(200), input.location)
    .input('duration', sql.VarChar(100), input.duration)
    .input('stipend', sql.Int, stipend)
    .input('stipendMax', sql.Int, stipendMax)
    .input('deadline', sql.DateTime, deadline)
    .input('minCgpa', sql.Float, input.minCgpa)
    .input('skills', sql.NVarChar(sql.MAX), skills)
    .input('branches', sql.NVarChar(sql.MAX), branches)
    .input('years', sql.NVarChar(sql.MAX), years)
    .input('link', sql.VarChar(500), input.link || null)
    .input('isActive', sql.Bit, active)
    .input('publicationStatus', sql.VarChar(20), input.status)

  if (id === undefined) {
    return request.query<{ id: number; created_at: Date }>(`
      INSERT INTO internships (
        department_id, created_by_faculty_id, company, role, description, eligibility, source,
        mode, location, duration, stipend, stipend_max, deadline, min_cgpa, skills, branches, years, link,
        is_active, is_verified, publication_status, created_at
      )
      OUTPUT INSERTED.id, INSERTED.created_at
      VALUES (
        @departmentId, @facultyId, @company, @role, @description, @eligibility, 'College Opportunity',
        @mode, @location, @duration, @stipend, @stipendMax, @deadline, @minCgpa, @skills, @branches, @years, @link,
        @isActive, 1, @publicationStatus, GETUTCDATE()
      )
    `)
  }

  request.input('id', sql.Int, id)
  return request.query<{ id: number; created_at: Date }>(`
    UPDATE internships
    SET company = @company, role = @role, description = @description, eligibility = @eligibility,
        mode = @mode, location = @location, duration = @duration, stipend = @stipend, stipend_max = @stipendMax,
        deadline = @deadline, min_cgpa = @minCgpa, skills = @skills, branches = @branches,
        years = @years, link = @link, is_active = @isActive, is_verified = 1,
        publication_status = @publicationStatus
    OUTPUT INSERTED.id, INSERTED.created_at
    WHERE id = @id AND created_by_faculty_id = @facultyId AND source = 'College Opportunity'
  `)
}

async function getEligibleCount(pool: Awaited<ReturnType<typeof getPool>>, input: OpportunityInput) {
  return (await findEligibleStudents(pool, input)).length
}

async function notifyEligibleStudents(
  userIds: number[],
  opportunityId: number,
  input: OpportunityInput,
) {
  if (!userIds.length) {
    return { eligibleStudents: 0, inAppSaved: 0, emailsSent: 0, emailsFailed: 0 }
  }
  const delivery = await notify({
    userIds,
    type: 'internship',
    category: 'internships',
    title: `New internship: ${input.company}`.slice(0, 200),
    message: `${input.role} at ${input.company} is open to students matching the listed branch, year, and CGPA criteria.`,
    link: `/internships/${opportunityId}`,
    metadata: { internshipId: opportunityId },
    dedupeKey: `faculty-opportunity:${opportunityId}:${input.deadline}`,
    sendEmail: true,
  })
  return { eligibleStudents: userIds.length, ...delivery }
}

function parseArray<T extends string | number>(value: string | T[] | null, valid: (item: unknown) => item is T): T[] {
  if (Array.isArray(value)) {
    if (!value.every(valid)) throw new Error('Stored opportunity criteria are invalid.')
    return value
  }
  if (!value) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('Stored opportunity criteria are invalid.')
  }
  if (!Array.isArray(parsed) || !parsed.every(valid)) throw new Error('Stored opportunity criteria are invalid.')
  return parsed
}

function storedOpportunityInput(row: OpportunityRow): OpportunityInput {
  const status = row.publication_status ?? (row.is_active ? 'Active' : 'Closed')
  if (status !== 'Draft' && status !== 'Active' && status !== 'Closed') {
    throw new Error(`Opportunity ${row.id} has an invalid publication status.`)
  }
  if (row.mode !== 'Remote' && row.mode !== 'On-site' && row.mode !== 'Hybrid') {
    throw new Error(`Opportunity ${row.id} has an invalid mode.`)
  }
  const branches = parseArray(row.branches, (item): item is string => typeof item === 'string')
  const years = parseArray(row.years, (item): item is number => typeof item === 'number' && Number.isInteger(item))
  return {
    company: row.company,
    role: row.role,
    duration: row.duration,
    mode: row.mode,
    location: row.location === 'College campus' ? '' : row.location,
    stipend: row.stipend === null ? '' : String(row.stipend),
    stipendMax: row.stipend_max === null ? '' : String(row.stipend_max),
    deadline: row.deadline ?? '',
    skills: parseArray(row.skills, (item): item is string => typeof item === 'string').join(', '),
    description: row.description ?? '',
    link: row.link ?? '',
    branches,
    years,
    minCgpa: row.min_cgpa ?? 0,
    status,
  }
}

async function requireFaculty(request: NextRequest) {
  const user = await authenticate(request)
  return requireVerifiedFaculty(user)
}

export async function GET(request: NextRequest) {
  try {
    const { facultyId } = await requireFaculty(request)
    const pool = await getPool()
    if (request.nextUrl.searchParams.get('eligible') === '1') {
      const query = request.nextUrl.searchParams
      const criteria = eligibilityQuerySchema.safeParse({
        branches: query.getAll('branch'),
        years: query.getAll('year'),
        minCgpa: query.get('minCgpa') ?? undefined,
      })
      if (!criteria.success) {
        return NextResponse.json({ error: 'Check the eligibility criteria.' }, { status: 422 })
      }
      const eligibleUserIds = await findEligibleStudents(pool, criteria.data)
      return NextResponse.json({ eligible: eligibleUserIds.length })
    }

    const result = await pool.request()
      .input('facultyId', sql.Int, facultyId)
      .query<OpportunityRow>(`
        SELECT id, company, role, description, mode, location, duration, stipend, stipend_max,
               CONVERT(varchar(10), deadline, 23) AS deadline, skills, branches, years,
               min_cgpa, link, is_active, publication_status, created_at
        FROM internships
        WHERE created_by_faculty_id = @facultyId AND source = 'College Opportunity'
        ORDER BY created_at DESC, id DESC
      `)
    const interestedResult = await pool.request()
      .input('facultyId', sql.Int, facultyId)
      .query<{ internship_id: number; student_id: number }>(`
        SELECT a.internship_id, a.student_id
        FROM internship_applications a
        INNER JOIN internships i ON i.id = a.internship_id
        WHERE i.created_by_faculty_id = @facultyId AND i.source = 'College Opportunity'
      `)
    const interestedByOpportunity = new Map<number, string[]>()
    for (const application of interestedResult.recordset) {
      interestedByOpportunity.set(
        application.internship_id,
        [...(interestedByOpportunity.get(application.internship_id) ?? []), String(application.student_id)],
      )
    }

    const opportunities = await Promise.all(result.recordset.map(async (row) => {
      const input = storedOpportunityInput(row)
      return toClientOpportunity(
        row.id,
        input,
        await getEligibleCount(pool, input),
        new Date(row.created_at),
        interestedByOpportunity.get(row.id) ?? [],
      )
    }))
    return NextResponse.json({ opportunities })
  } catch (error) {
    return apiErrorResponse(error, 'Faculty opportunities request failed')
  }
}

export async function POST(request: NextRequest) {
  try {
    const { facultyId, departmentId } = await requireFaculty(request)
    const input = createOpportunitySchema.parse(await readJson(request))
    const pool = await getPool()
    const eligibleUserIds = await findEligibleStudents(pool, input)
    const result = await saveOpportunity(pool, facultyId, departmentId, input)
    const saved = result.recordset[0]
    if (!saved) throw new Error('The opportunity was not saved.')
    const notification = input.status === 'Active'
      ? await notifyEligibleStudents(eligibleUserIds, saved.id, input)
      : { eligibleStudents: 0, inAppSaved: 0, emailsSent: 0, emailsFailed: 0 }
    return NextResponse.json({
      opportunity: toClientOpportunity(saved.id, input, eligibleUserIds.length, new Date(saved.created_at)),
      notification,
    }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the internship details and eligibility criteria.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty opportunity creation failed')
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { facultyId, departmentId } = await requireFaculty(request)
    const { id: rawId, ...input } = updateOpportunitySchema.parse(await readJson(request))
    const id = Number(rawId)
    if (!Number.isSafeInteger(id)) throw new ApiError('Opportunity not found.', 404)

    const pool = await getPool()
    const existing = await pool.request()
      .input('id', sql.Int, id)
      .input('facultyId', sql.Int, facultyId)
      .query<{
        id: number
        publication_status: string | null
        is_active: boolean
        deadline: string | null
        company: string
        role: string
        min_cgpa: number | null
        branches: string | string[] | null
        years: string | number[] | null
      }>(`
        SELECT id, publication_status, is_active, CONVERT(varchar(10), deadline, 23) AS deadline,
               company, role, min_cgpa, branches, years
        FROM internships
        WHERE id = @id AND created_by_faculty_id = @facultyId AND source = 'College Opportunity'
      `)
    const previous = existing.recordset[0]
    if (!previous) throw new ApiError('Opportunity not found.', 404)

    const eligibleUserIds = await findEligibleStudents(pool, input)
    const previousStatus = previous.publication_status ?? (previous.is_active ? 'Active' : 'Closed')
    const shouldNotify = previousStatus !== 'Active'
      || previous.deadline !== input.deadline
      || previous.company !== input.company
      || previous.role !== input.role
      || previous.min_cgpa !== input.minCgpa
      || !sameValues(
        parseArray(previous.branches, (item): item is string => typeof item === 'string'),
        input.branches,
      )
      || !sameValues(
        parseArray(previous.years, (item): item is number => typeof item === 'number' && Number.isInteger(item)),
        input.years,
      )
    const result = await saveOpportunity(pool, facultyId, departmentId, input, id)
    const saved = result.recordset[0]
    if (!saved) throw new ApiError('Opportunity not found.', 404)
    const notification = input.status === 'Active' && shouldNotify
      ? await notifyEligibleStudents(eligibleUserIds, id, input)
      : { eligibleStudents: eligibleUserIds.length, inAppSaved: 0, emailsSent: 0, emailsFailed: 0 }
    return NextResponse.json({
      opportunity: toClientOpportunity(id, input, eligibleUserIds.length, new Date(saved.created_at)),
      notification,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Check the internship details and eligibility criteria.' }, { status: 422 })
    }
    return apiErrorResponse(error, 'Faculty opportunity update failed')
  }
}
