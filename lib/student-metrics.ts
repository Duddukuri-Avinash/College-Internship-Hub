type ProfileMetricsInput = {
  branch: string
  year: number
  section: string
  skills: string[]
  languages: string[]
  tools: string[]
  certifications: string[]
  linkedin: string
  github: string
  domain: string
  mode: string
  location: string
}

export function getProfileCompletion(account: ProfileMetricsInput | null, hasResume: boolean) {
  if (!account) return 0
  const sections = [
    account.branch !== 'Unassigned' && account.year > 0 && account.section !== 'Unassigned',
    account.skills.length > 0,
    account.languages.length > 0,
    account.tools.length > 0,
    account.certifications.length > 0,
    Boolean(account.linkedin && account.github),
    Boolean(account.domain && account.mode && account.location),
    hasResume,
  ]
  return Math.round((sections.filter(Boolean).length / sections.length) * 100)
}

export function getInternshipReadiness(account: ProfileMetricsInput | null, hasResume: boolean) {
  if (!account) return 0
  const signals = [
    account.skills.length > 0,
    account.languages.length > 0,
    account.tools.length > 0,
    account.certifications.length > 0,
    Boolean(account.linkedin && account.github),
    Boolean(account.domain && account.mode && account.location),
    hasResume,
  ]
  return Math.round((signals.filter(Boolean).length / signals.length) * 100)
}
