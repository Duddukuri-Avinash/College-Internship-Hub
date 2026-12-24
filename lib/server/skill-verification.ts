import skillCatalog from '@/lib/server/skill-catalog.json'
import { getPool, sql } from '@/lib/server/db'
import { ApiError } from '@/lib/server/http'
import type { CurrentUser } from '@/lib/server/auth'

const rateHits = new Map<string, number[]>()
const knownSkills = new Set(skillCatalog.skills)
const technicalSkills = new Set(skillCatalog.technicalSkills)

function jsonValue<T>(value: T | string): T {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as T
  } catch {
    throw new ApiError('Stored roadmap data is invalid.', 500)
  }
}

export function studentId(user: CurrentUser): number {
  if (user.student_id === null) throw new ApiError('Skill verification is available to students only.', 403)
  return user.student_id
}

export function checkSkill(value: string, extraSkills: ReadonlySet<string> = new Set()): string {
  const skill = value.trim()
  if (!knownSkills.has(skill) && !extraSkills.has(skill)) throw new ApiError('Unknown skill.', 422)
  return skill
}

export function isTechnicalSkill(skill: string): boolean {
  return technicalSkills.has(skill)
}

export function rateLimit(userId: number, action: string, limit = 10) {
  const now = Date.now()
  const key = `${userId}:${action}`
  const hits = (rateHits.get(key) ?? []).filter((hit) => now - hit < 60_000)
  if (hits.length >= limit) throw new ApiError('Too many requests. Try again shortly.', 429)
  hits.push(now)
  rateHits.set(key, hits)
}

export async function getRoadmapSkills(): Promise<Set<string>> {
  const market = process.env.ROADMAP_MARKET ?? 'India'
  const pool = await getPool()
  const result = await pool
    .request()
    .input('market', sql.VarChar(80), market)
    .query<{ roadmaps: string | unknown[] }>(`
      SELECT TOP (1) roadmaps
      FROM roadmap_snapshots
      WHERE market = @market
      ORDER BY month DESC
    `)
  const latest = result.recordset[0]?.roadmaps
  if (!latest) return new Set()
  const roadmaps = jsonValue<unknown[]>(latest)
  return new Set(roadmaps.flatMap((item) => {
    if (!item || typeof item !== 'object' || !('steps' in item) || !Array.isArray(item.steps)) return []
    return item.steps.flatMap((step) =>
      step && typeof step === 'object' && 'skill' in step && typeof step.skill === 'string' ? [step.skill] : [],
    )
  }))
}

export async function getVerifications(user: CurrentUser) {
  const id = studentId(user)
  const pool = await getPool()
  const result = await pool
    .request()
    .input('studentId', sql.Int, id)
    .query<{ skill: string; method: string | null; detail: string | null; verified_at: Date | null }>(`
      SELECT skill, method, detail, verified_at
      FROM verifications
      WHERE student_id = @studentId AND skill IS NOT NULL
        AND (method IS NULL OR method <> 'quiz')
        AND (method IS NULL OR method <> 'github' OR detail LIKE '%#source-tests-v2:%')
    `)
  return {
    verifications: result.recordset.map((row) => ({
      skill: row.skill,
      method: row.method,
      detail: row.detail,
      verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    })),
  }
}
