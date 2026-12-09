import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'

import { authenticate } from '@/lib/server/auth'
import { getPool, sql } from '@/lib/server/db'
import { ApiError, apiErrorResponse, readJson } from '@/lib/server/http'

const branchSchema = z.object({
  code: z.string().trim().regex(/^[A-Z&-]{2,20}$/),
  name: z.string().trim().min(3).max(120),
  students: z.number().int().min(0),
  archived: z.boolean(),
})
const sectionSchema = z.object({
  id: z.string().min(1).max(100),
  branch: z.string().regex(/^[A-Z&-]{2,20}$/),
  year: z.number().int().min(1).max(4),
  name: z.string().trim().min(1).max(10),
  archived: z.boolean(),
})
const yearSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().trim().min(1).max(20),
  current: z.boolean(),
  archived: z.boolean(),
})
const eligibilitySchema = z.object({
  minCgpa: z.number().min(0).max(10),
  years: z.array(z.number().int().min(1).max(4)).min(1).max(4),
})
const settingsSchema = z.object({
  institution: z.string().trim().min(3).max(200),
  academicYear: z.string().max(20),
  sla: z.number().int().min(1).max(14),
  maxFile: z.number().min(1).max(25),
  reminderDays: z.number().int().min(1).max(365),
  escalateDays: z.number().int().min(1).max(365),
  fileTypes: z.array(z.string().max(10)).max(10),
  retentionYears: z.number().int().min(1).max(100),
  hideCgpa: z.boolean(),
  anonymousExperiences: z.boolean(),
  aiResume: z.boolean(),
  aiRoadmap: z.boolean(),
  aiRecommendations: z.boolean(),
})

const schemas = {
  branches: z.array(branchSchema).max(100).superRefine((branches, context) => {
    const codes = new Set<string>()
    for (const [index, branch] of branches.entries()) {
      if (codes.has(branch.code)) context.addIssue({ code: 'custom', path: [index, 'code'], message: 'Branch codes must be unique.' })
      codes.add(branch.code)
    }
  }),
  sections: z.array(sectionSchema).max(2000).superRefine((sections, context) => {
    const keys = new Set<string>()
    for (const [index, section] of sections.entries()) {
      const key = `${section.branch}:${section.year}:${section.name.toUpperCase()}`
      if (keys.has(key)) context.addIssue({ code: 'custom', path: [index], message: 'Sections must be unique for each branch and year.' })
      keys.add(key)
    }
  }),
  years: z.array(yearSchema).max(100).superRefine((years, context) => {
    const labels = new Set<string>()
    for (const [index, year] of years.entries()) {
      if (labels.has(year.label)) context.addIssue({ code: 'custom', path: [index, 'label'], message: 'Academic year labels must be unique.' })
      labels.add(year.label)
    }
  }),
  eligibility: eligibilitySchema,
  settings: settingsSchema,
}

const updateSchema = z.object({
  key: z.enum(['branches', 'sections', 'years', 'eligibility', 'settings']),
  value: z.unknown(),
})

type ConfigKey = keyof typeof schemas
type ConfigRow = { config_key: string; config_value: string }

function parseConfigValue(key: ConfigKey, value: unknown) {
  switch (key) {
    case 'branches': return schemas.branches.parse(value)
    case 'sections': return schemas.sections.parse(value)
    case 'years': return schemas.years.parse(value)
    case 'eligibility': return schemas.eligibility.parse(value)
    case 'settings': return schemas.settings.parse(value)
  }
}

async function requireAdmin(request: NextRequest) {
  const user = await authenticate(request)
  if (user.role !== 'admin') throw new ApiError('Administrator access required.', 403)
  return user
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request)
    const pool = await getPool()
    const result = await pool.request().query<ConfigRow>('SELECT config_key, config_value FROM admin_config')
    const config: Partial<Record<ConfigKey, unknown>> = {}
    for (const row of result.recordset) {
      if (!(row.config_key in schemas)) continue
      const key = row.config_key as ConfigKey
      config[key] = parseConfigValue(key, JSON.parse(row.config_value))
    }
    return NextResponse.json(config, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Stored admin configuration is invalid.' }, { status: 500 })
    return apiErrorResponse(error, 'Admin configuration request failed')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAdmin(request)
    const input = updateSchema.parse(await readJson(request))
    const key = input.key
    const value = parseConfigValue(key, input.value)
    const pool = await getPool()
    const transaction = new sql.Transaction(pool)
    await transaction.begin()
    try {
      if (key === 'branches') {
        for (const branch of schemas.branches.parse(value)) {
          await transaction.request()
            .input('code', sql.VarChar(20), branch.code)
            .input('name', sql.NVarChar(120), branch.name)
            .input('isActive', sql.Bit, !branch.archived)
            .query(`
              IF EXISTS (SELECT 1 FROM departments WHERE code = @code)
                UPDATE departments SET name = @name, is_active = @isActive WHERE code = @code
              ELSE
                INSERT INTO departments (name, code, is_active, created_at)
                VALUES (@name, @code, @isActive, GETUTCDATE())
            `)
        }
      }
      await transaction.request()
        .input('key', sql.VarChar(50), key)
        .input('value', sql.NVarChar(sql.MAX), JSON.stringify(value))
        .input('userId', sql.Int, user.id)
        .query(`
          IF EXISTS (SELECT 1 FROM admin_config WHERE config_key = @key)
            UPDATE admin_config
            SET config_value = @value, updated_by_user_id = @userId, updated_at = GETUTCDATE()
            WHERE config_key = @key
          ELSE
            INSERT INTO admin_config (config_key, config_value, updated_by_user_id, updated_at)
            VALUES (@key, @value, @userId, GETUTCDATE())
        `)
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return NextResponse.json({ status: 'saved' })
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid admin configuration.' }, { status: 422 })
    return apiErrorResponse(error, 'Admin configuration save failed')
  }
}
