'use client'

import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { toast } from 'sonner'
import {
  academicYearsSeed,
  announcementsSeed,
  approvalsSeed,
  auditSeed,
  branchesSeed,
  companiesSeed,
  facultySeed,
  listingsSeed,
  moderationSeed,
  roadmapsSeed,
  rolesSeed,
  scheduledReportsSeed,
  sectionsSeed,
  studentsSeed,
  templatesSeed,
  ticketsSeed,
  type AcademicYear,
  type AdminAnnouncement,
  type AdminFaculty,
  type AdminStudent,
  type AuditCategory,
  type AuditEntry,
  type Branch,
  type Company,
  type FacultyApproval,
  type Listing,
  type ModItem,
  type Roadmap,
  type RoleDef,
  type ScheduledReport,
  type Section,
  type TemplateKey,
  type Ticket,
} from '@/lib/admin-data'

type Set<T> = Dispatch<SetStateAction<T>>

export type PlatformSettings = {
  institution: string
  academicYear: string
  sla: number
  maxFile: number
  reminderDays: number
  escalateDays: number
  fileTypes: string[]
  retentionYears: number
  hideCgpa: boolean
  anonymousExperiences: boolean
  aiResume: boolean
  aiRoadmap: boolean
  aiRecommendations: boolean
}

type EligibilityDefaults = { minCgpa: number; years: number[] }
type PersistedAdminConfig = {
  branches: Branch[]
  sections: Section[]
  years: AcademicYear[]
  eligibility: EligibilityDefaults
  settings: PlatformSettings
}

function resolveUpdate<T>(current: T, update: SetStateAction<T>): T {
  return typeof update === 'function' ? (update as (previous: T) => T)(current) : update
}

type Store = {
  students: AdminStudent[]
  setStudents: Set<AdminStudent[]>
  faculty: AdminFaculty[]
  setFaculty: Set<AdminFaculty[]>
  unassignedVerificationCount: number
  approvals: FacultyApproval[]
  setApprovals: Set<FacultyApproval[]>
  branches: Branch[]
  setBranches: Set<Branch[]>
  sections: Section[]
  setSections: Set<Section[]>
  years: AcademicYear[]
  setYears: Set<AcademicYear[]>
  eligibility: { minCgpa: number; years: number[] }
  setEligibility: Set<{ minCgpa: number; years: number[] }>
  roles: RoleDef[]
  setRoles: Set<RoleDef[]>
  saveRoles: (roles: RoleDef[]) => Promise<void>
  listings: Listing[]
  setListings: Set<Listing[]>
  companies: Company[]
  setCompanies: Set<Company[]>
  moderation: ModItem[]
  setModeration: Set<ModItem[]>
  announcements: AdminAnnouncement[]
  setAnnouncements: Set<AdminAnnouncement[]>
  audit: AuditEntry[]
  log: (action: string, category: AuditCategory, target: string, before?: Record<string, string>, after?: Record<string, string>) => void
  roadmaps: Roadmap[]
  setRoadmaps: Set<Roadmap[]>
  templates: typeof templatesSeed
  setTemplates: Set<typeof templatesSeed>
  tickets: Ticket[]
  setTickets: Set<Ticket[]>
  scheduled: ScheduledReport[]
  setScheduled: Set<ScheduledReport[]>
  settings: PlatformSettings
  setSettings: Set<PlatformSettings>
  saveSettings: (settings: Partial<PlatformSettings>) => Promise<void>
}

export type { TemplateKey }

const Ctx = createContext<Store | null>(null)

function nowStamp() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function AdminStoreProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const [students, setStudents] = useState(studentsSeed)
  const [faculty, setFaculty] = useState(facultySeed)
  const [unassignedVerificationCount, setUnassignedVerificationCount] = useState(0)
  const [approvals, setApprovals] = useState(approvalsSeed)
  const [branches, setBranchesState] = useState(branchesSeed)
  const [sections, setSectionsState] = useState(sectionsSeed)
  const [years, setYearsState] = useState(academicYearsSeed)
  const [eligibility, setEligibilityState] = useState<EligibilityDefaults>({ minCgpa: 6.5, years: [3, 4] })
  const [roles, setRoles] = useState(rolesSeed)
  const [listings, setListings] = useState(listingsSeed)
  const [companies, setCompanies] = useState(companiesSeed)
  const [moderation, setModeration] = useState(moderationSeed)
  const [announcements, setAnnouncements] = useState(announcementsSeed)
  const [audit, setAudit] = useState(auditSeed)
  const [roadmaps, setRoadmaps] = useState(roadmapsSeed)
  const [templates, setTemplates] = useState(templatesSeed)
  const [tickets, setTickets] = useState(ticketsSeed)
  const [scheduled, setScheduled] = useState(scheduledReportsSeed)
  const defaultSettings: PlatformSettings = {
    institution: 'R.V.R & J.C College of Engineering',
    academicYear: '',
    sla: 3,
    maxFile: 5,
    reminderDays: 2,
    escalateDays: 5,
    fileTypes: ['PDF', 'JPG', 'PNG'],
    retentionYears: 5,
    hideCgpa: true,
    anonymousExperiences: true,
    aiResume: true,
    aiRoadmap: true,
    aiRecommendations: true,
  }
  const [settings, setSettingsState] = useState<PlatformSettings>(defaultSettings)
  const configRef = useRef<PersistedAdminConfig>({
    branches: branchesSeed,
    sections: sectionsSeed,
    years: academicYearsSeed,
    eligibility: { minCgpa: 6.5, years: [3, 4] },
    settings: defaultSettings,
  })
  const confirmedConfigRef = useRef(configRef.current)
  const configSaveSequence = useRef<Record<keyof PersistedAdminConfig, number>>({
    branches: 0,
    sections: 0,
    years: 0,
    eligibility: 0,
    settings: 0,
  })
  const configSaveQueue = useRef<Record<keyof PersistedAdminConfig, Promise<void>>>({
    branches: Promise.resolve(),
    sections: Promise.resolve(),
    years: Promise.resolve(),
    eligibility: Promise.resolve(),
    settings: Promise.resolve(),
  })

  function persistConfig<K extends keyof PersistedAdminConfig>(key: K, value: PersistedAdminConfig[K]): Promise<void> {
    const sequence = ++configSaveSequence.current[key]
    const save = configSaveQueue.current[key].catch(() => undefined).then(async () => {
      const response = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      })
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Could not save ${key} configuration (HTTP ${response.status}).`)
      confirmedConfigRef.current = { ...confirmedConfigRef.current, [key]: value }
    })
    configSaveQueue.current[key] = save
    void save.catch((error: unknown) => {
      if (sequence !== configSaveSequence.current[key]) return
      toast.error(error instanceof Error ? error.message : `Could not save ${key} configuration.`)
      const confirmed = confirmedConfigRef.current[key]
      configRef.current = { ...configRef.current, [key]: confirmed }
      if (key === 'branches') setBranchesState(confirmed as PersistedAdminConfig['branches'])
      if (key === 'sections') setSectionsState(confirmed as PersistedAdminConfig['sections'])
      if (key === 'years') setYearsState(confirmed as PersistedAdminConfig['years'])
      if (key === 'eligibility') setEligibilityState(confirmed as PersistedAdminConfig['eligibility'])
      if (key === 'settings') setSettingsState(confirmed as PersistedAdminConfig['settings'])
    })
    return save
  }

  const setBranches: Set<Branch[]> = (update) => {
    const next = resolveUpdate(configRef.current.branches, update)
    configRef.current = { ...configRef.current, branches: next }
    setBranchesState(next)
    persistConfig('branches', next)
  }
  const setSections: Set<Section[]> = (update) => {
    const next = resolveUpdate(configRef.current.sections, update)
    configRef.current = { ...configRef.current, sections: next }
    setSectionsState(next)
    persistConfig('sections', next)
  }
  const setYears: Set<AcademicYear[]> = (update) => {
    const next = resolveUpdate(configRef.current.years, update)
    configRef.current = { ...configRef.current, years: next }
    setYearsState(next)
    persistConfig('years', next)
  }
  const setEligibility: Set<EligibilityDefaults> = (update) => {
    const next = resolveUpdate(configRef.current.eligibility, update)
    configRef.current = { ...configRef.current, eligibility: next }
    setEligibilityState(next)
    persistConfig('eligibility', next)
  }
  const setSettings: Set<PlatformSettings> = (update) => {
    const next = resolveUpdate(configRef.current.settings, update)
    configRef.current = { ...configRef.current, settings: next }
    setSettingsState(next)
    void persistConfig('settings', next)
  }
  const saveSettings: Store['saveSettings'] = async (update) => {
    const next = { ...configRef.current.settings, ...update }
    configRef.current = { ...configRef.current, settings: next }
    setSettingsState(next)
    await persistConfig('settings', next)
  }

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/admin/config', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load admin configuration.')
        return result as Partial<PersistedAdminConfig>
      })
      .then((result) => {
        if (!active) return
        const loaded = { ...result }
        for (const key of Object.keys(configSaveSequence.current) as (keyof PersistedAdminConfig)[]) {
          if (configSaveSequence.current[key] > 0) delete loaded[key]
        }
        configRef.current = { ...configRef.current, ...loaded }
        confirmedConfigRef.current = { ...confirmedConfigRef.current, ...loaded }
        if (loaded.branches) setBranchesState(loaded.branches)
        if (loaded.sections) setSectionsState(loaded.sections)
        if (loaded.years) setYearsState(loaded.years)
        if (loaded.eligibility) setEligibilityState(loaded.eligibility)
        if (loaded.settings) setSettingsState(loaded.settings)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load admin configuration.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/admin/announcements', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load announcement history.')
        return result as { announcements: AdminAnnouncement[] }
      })
      .then((result) => {
        if (active) setAnnouncements(result.announcements)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load announcement history.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/admin/data')
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load admin data.')
        return result as {
          students: AdminStudent[]
          faculty: AdminFaculty[]
          approvals: FacultyApproval[]
          listings: Listing[]
          audit: AuditEntry[]
          unassignedVerificationCount: number
        }
      })
      .then((result) => {
        if (!active) return
        setStudents(result.students)
        setFaculty(result.faculty)
        setUnassignedVerificationCount(result.unassignedVerificationCount)
        setApprovals(result.approvals)
        setListings(result.listings)
        setAudit(result.audit)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load admin data.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/admin/roles', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load role permissions.')
        return result as { roles: RoleDef[] }
      })
      .then((result) => {
        if (active) setRoles(result.roles)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load role permissions.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  const saveRoles: Store['saveRoles'] = async (nextRoles) => {
    const response = await fetch('/api/admin/roles', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roles: nextRoles.filter((role) => !role.locked) }),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.error ?? 'Could not save role permissions.')
    setRoles(nextRoles)
  }

  const log: Store['log'] = (action, category, target, before, after) => {
    const id = `l${Date.now()}${Math.random().toString(36).slice(2, 5)}`
    setAudit((a) => [{ id, actor: 'Admin session', action, category, target, time: nowStamp(), before, after }, ...a])
    void fetch('/api/admin/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, category, target, before, after }),
    }).then(async (response) => {
      const result: { error?: string } = await response.json()
      if (!response.ok) throw new Error(result.error || `Audit entry could not be saved (HTTP ${response.status}).`)
    }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Audit entry could not be saved.')
    })
  }

  return (
    <Ctx.Provider
      value={{
        students, setStudents, faculty, setFaculty, unassignedVerificationCount, approvals, setApprovals, branches, setBranches, sections, setSections, years, setYears,
        eligibility, setEligibility, roles, setRoles, saveRoles, listings, setListings, companies, setCompanies, moderation, setModeration,
        announcements, setAnnouncements, audit, log, roadmaps, setRoadmaps, templates, setTemplates, tickets, setTickets,
        scheduled, setScheduled, settings, setSettings, saveSettings,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export function useAdmin() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useAdmin must be used inside AdminStoreProvider')
  return s
}
