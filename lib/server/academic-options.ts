import { branches as defaultBranches } from '@/lib/branches'
import { getPool } from '@/lib/server/db'

export type BranchOption = { code: string; name: string }
export type SectionOption = { branch: string; year: number; name: string }

type ConfigRow = { config_key: string; config_value: string }

export async function getAcademicOptions() {
  const pool = await getPool()
  const result = await pool.request().query<ConfigRow>(`
    SELECT config_key, config_value
    FROM admin_config
    WHERE config_key IN ('branches', 'sections')
  `)
  const config = new Map(result.recordset.map((row) => [row.config_key, JSON.parse(row.config_value)]))
  const savedBranches = config.get('branches') as { code: string; name: string; archived: boolean }[] | undefined
  const savedSections = config.get('sections') as { branch: string; year: number; name: string; archived: boolean }[] | undefined
  const branches = (savedBranches ?? defaultBranches)
    .filter((branch) => !('archived' in branch) || !branch.archived)
    .map(({ code, name }) => ({ code, name }))
  const sections = savedSections
    ? savedSections.filter((section) => !section.archived).map(({ branch, year, name }) => ({ branch, year, name }))
    : branches.flatMap(({ code }) => [1, 2, 3, 4].flatMap((year) => ['A', 'B', 'C', 'D'].map((name) => ({ branch: code, year, name }))))

  return { branches, sections, years: [1, 2, 3, 4] }
}
