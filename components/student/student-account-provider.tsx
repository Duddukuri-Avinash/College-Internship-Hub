'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { AuthProfile } from '@/lib/supabase/auth'
import { extractResumeSkills } from '@/lib/resume-skills'
import {
  getInternshipReadiness as calculateInternshipReadiness,
  getProfileCompletion as calculateProfileCompletion,
} from '@/lib/student-metrics'

export type StudentAccount = {
  fullName: string
  email: string
  rollNumber: string
  phone: string
  branch: string
  year: number
  section: string
  cgpa: number | null
  skills: string[]
  languages: string[]
  tools: string[]
  certifications: string[]
  linkedin: string
  github: string
  domain: string
  mode: string
  location: string
  dob: string
  gender: string
  address: string
  about: string
  portfolioSemesters: { sem: number; sgpa: number }[]
  portfolioEducation: { level: string; institution: string; period: string; score: string }[]
  portfolioProjects: { title: string; summary: string; tech: string[]; url: string }[]
  portfolioAchievements: string[]
  mentor: string
  academicMemos: {
    id: string
    semester: number
    title: string
    fileName: string
    createdAt: string
  }[]
  certificates: {
    id: string
    title: string
    fileName: string
    status: 'Pending' | 'Verified' | 'Rejected' | 'Additional Proof Required'
    createdAt: string
  }[]
  internships: {
    id: string
    company: string
    role: string
    period: string
    status: string
    offerStatus: string
    certificateStatus: string | null
  }[]
}

export type StudentResume = {
  id: string
  fileName: string
  storagePath: string
  mimeType: string
  sizeBytes: number
}

export function getProfileCompletion(account: StudentAccount | null, resume: StudentResume | null) {
  return calculateProfileCompletion(account, Boolean(resume))
}

export function getInternshipReadiness(account: StudentAccount | null, resume: StudentResume | null) {
  return calculateInternshipReadiness(account, Boolean(resume))
}

type StudentAccountContextValue = {
  account: StudentAccount | null
  resume: StudentResume | null
  loading: boolean
  updatePhone: (phone: string) => Promise<void>
  updateStudentDetails: (details: {
    branch: string
    year: number
    section: string
    cgpa: number | null
    skills: string[]
    languages: string[]
    tools: string[]
    certifications: string[]
    linkedin: string
    github: string
    domain: string
    mode: string
    location: string
    dob: string
    gender: string
    address: string
    about?: string
    portfolioSemesters?: { sem: number; sgpa: number }[]
    portfolioEducation?: { level: string; institution: string; period: string; score: string }[]
    portfolioProjects?: { title: string; summary: string; tech: string[]; url: string }[]
    portfolioAchievements?: string[]
  }) => Promise<void>
  uploadResume: (file: File) => Promise<void>
  syncResumeSkills: () => Promise<string[]>
  submitVerificationDocument: (file: File, kind: 'offer_letter' | 'certificate' | 'other') => Promise<void>
  uploadAcademicMemo: (file: File, semester: number) => Promise<void>
  downloadResume: () => Promise<string>
}

const StudentAccountContext = createContext<StudentAccountContextValue | null>(null)

export function StudentAccountProvider({ profile, children }: { profile: AuthProfile; children: ReactNode }) {
  const [account, setAccount] = useState<StudentAccount | null>(null)
  const [resume, setResume] = useState<StudentResume | null>(null)
  const [loading, setLoading] = useState(true)

  const loadAccount = useCallback(async () => {
    if (profile.role !== 'student') return
    const response = await fetch('/api/student/me', { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to load student account details.')
    setAccount(result.account)
    setResume(result.account.resume)
  }, [profile.email, profile.full_name, profile.id, profile.role])

  useEffect(() => {
    let active = true
    setLoading(true)
    void loadAccount()
      .catch((error: unknown) => {
        console.error('Unable to load student account details:', error)
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to load student account details.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [loadAccount])

  useEffect(() => {
    let active = true
    const refreshAccount = () => {
      if (document.visibilityState !== 'visible') return
      void loadAccount().catch((error: unknown) => {
        console.error('Unable to refresh student account details:', error)
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to refresh student account details.')
      })
    }
    window.addEventListener('focus', refreshAccount)
    return () => {
      active = false
      window.removeEventListener('focus', refreshAccount)
    }
  }, [loadAccount])

  const updatePhone = useCallback(async (phone: string) => {
    const current = account
    if (!current) throw new Error('Student account details are not loaded.')
    const response = await fetch('/api/student/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...current, phone: phone.trim() }),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => ({}))
      throw new Error(result.error ?? result.detail ?? 'Unable to update your phone number.')
    }
    setAccount((current) => current ? { ...current, phone: phone.trim() } : current)
  }, [account])

  const updateStudentDetails = useCallback(async (details: {
    branch: string
    year: number
    section: string
    cgpa: number | null
    skills: string[]
    languages: string[]
    tools: string[]
    certifications: string[]
    linkedin: string
    github: string
    domain: string
    mode: string
    location: string
    dob: string
    gender: string
    address: string
    about?: string
    portfolioSemesters?: { sem: number; sgpa: number }[]
    portfolioEducation?: { level: string; institution: string; period: string; score: string }[]
    portfolioProjects?: { title: string; summary: string; tech: string[]; url: string }[]
    portfolioAchievements?: string[]
  }) => {
    const response = await fetch('/api/student/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...details, phone: account?.phone ?? '' }),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => ({}))
      throw new Error(result.error ?? result.detail ?? 'Unable to update student details.')
    }
    setAccount((current) => current ? {
      ...current,
      ...details,
      linkedin: details.linkedin.trim(),
      github: details.github.trim(),
      domain: details.domain.trim(),
      mode: details.mode.trim(),
      location: details.location.trim(),
      gender: details.gender.trim(),
      address: details.address.trim(),
    } : current)
  }, [account?.phone])

  const uploadResume = useCallback(async (file: File) => {
    const body = new FormData()
    body.append('file', file)
    const response = await fetch('/api/student/me/documents/resume', { method: 'POST', body })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to upload your resume.')
    setResume(result.document)
  }, [])

  const syncResumeSkills = useCallback(async () => {
    if (!resume) return []
    const downloadResponse = await fetch(`/api/student/documents/${resume.id}/download`)
    if (!downloadResponse.ok) {
      const result = await downloadResponse.json().catch(() => null) as { error?: string; detail?: string } | null
      if (downloadResponse.status === 401) {
        throw new Error('Your session has expired. Sign in again to sync skills from your resume.')
      }
      throw new Error(result?.error ?? result?.detail ?? `Unable to download your resume (HTTP ${downloadResponse.status}).`)
    }
    const detectedSkills = await extractResumeSkills(new File([await downloadResponse.blob()], resume.fileName, { type: resume.mimeType }))
    if (!detectedSkills.length) return []

    const current = account
    if (!current) return detectedSkills
    const skills = [...new Set([...current.skills, ...detectedSkills])]
    if (skills.length === current.skills.length) return detectedSkills

    const saveResponse = await fetch('/api/student/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...current, skills, languages: current.languages }),
    })
    if (!saveResponse.ok) throw new Error('Unable to save detected resume skills.')
    setAccount((value) => value ? { ...value, skills } : value)
    return detectedSkills
  }, [account, resume])

  const submitVerificationDocument = useCallback(async (file: File, kind: 'offer_letter' | 'certificate' | 'other') => {
    const body = new FormData()
    body.append('file', file)
    const response = await fetch(`/api/student/me/documents/${kind}`, { method: 'POST', body })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to upload your document.')
    await loadAccount()
  }, [loadAccount])

  const uploadAcademicMemo = useCallback(async (file: File, semester: number) => {
    const body = new FormData()
    body.append('file', file)
    body.append('semester', String(semester))
    const response = await fetch('/api/student/me/documents/marks_memo', { method: 'POST', body })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to upload the marks memo.')
    const uploaded = result.document
    if (
      !uploaded
      || typeof uploaded.id !== 'string'
      || typeof uploaded.title !== 'string'
      || typeof uploaded.fileName !== 'string'
      || uploaded.semester !== semester
      || typeof uploaded.createdAt !== 'string'
    ) {
      throw new Error('The server returned invalid marks memo details.')
    }
    const memo: StudentAccount['academicMemos'][number] = {
      id: uploaded.id,
      semester: uploaded.semester,
      title: uploaded.title,
      fileName: uploaded.fileName,
      createdAt: uploaded.createdAt,
    }
    setAccount((current) => current ? {
      ...current,
      academicMemos: [memo, ...current.academicMemos.filter((item) => item.semester !== semester)],
    } : current)
  }, [])

  const downloadResume = useCallback(async () => {
    if (!resume) throw new Error('Upload a resume first.')
    return `/api/student/documents/${resume.id}/download`
  }, [resume])

  return (
    <StudentAccountContext.Provider value={{ account, resume, loading, updatePhone, updateStudentDetails, uploadResume, syncResumeSkills, submitVerificationDocument, uploadAcademicMemo, downloadResume }}>
      {children}
    </StudentAccountContext.Provider>
  )
}

export function useStudentAccount() {
  const value = useContext(StudentAccountContext)
  if (!value) throw new Error('Student account details are unavailable outside the student portal.')
  return value
}
