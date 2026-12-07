'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { VerifyStatus } from '@/lib/data'
import {
  TODAY,
  announcementsSeed,
  deptStudents,
  facultyAccount,
  opportunitiesSeed,
  requestsSeed,
  verificationItems,
  type Announcement,
  type DeptStudent,
  type Opportunity,
  type StudentRequest,
  type VerificationItem,
} from '@/lib/faculty-data'

type Store = {
  students: DeptStudent[]
  reminders: Record<string, string>
  remind: (ids: string[]) => Promise<boolean>
  opportunities: Opportunity[]
  saveOpportunity: (o: Opportunity) => void
  updateOpportunity: (id: string, patch: Partial<Opportunity>) => void
  duplicateOpportunity: (id: string) => Promise<Opportunity | undefined> | undefined
  requests: StudentRequest[]
  updateRequest: (id: string, patch: Partial<StudentRequest>) => void
  replyRequest: (id: string, text: string) => void
  announcements: Announcement[]
  addAnnouncement: (a: Announcement) => void
  verifications: VerificationItem[]
  decide: (ids: string[], status: VerifyStatus, note?: string) => void
}

const FacultyStoreContext = createContext<Store | null>(null)

export function FacultyStoreProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const [students, setStudents] = useState(deptStudents)
  const [reminders, setReminders] = useState<Record<string, string>>({})
  const [opportunities, setOpportunities] = useState(opportunitiesSeed)
  const [requests, setRequests] = useState(requestsSeed)
  const [announcements, setAnnouncements] = useState(announcementsSeed)
  const [verifications, setVerifications] = useState(verificationItems)

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/faculty/opportunities', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load faculty opportunities.')
        return result as { opportunities: Opportunity[] }
      })
      .then((result) => {
        if (!active) return
        setOpportunities((current) => {
          const byId = new Map(result.opportunities.map((opportunity) => [opportunity.id, opportunity]))
          for (const opportunity of current) {
            if (!byId.has(opportunity.id)) byId.set(opportunity.id, opportunity)
          }
          return [...byId.values()]
        })
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load faculty opportunities.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    let active = true
    void fetch('/api/faculty/students')
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load faculty students.')
        return result as { students: typeof deptStudents }
      })
      .then((result) => {
        if (active) setStudents(result.students)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load faculty students.')
      })
    return () => {
      active = false
    }
  }, [enabled])

  const value = useMemo<Store>(
    () => ({
      students,
      reminders,
      remind: async (ids) => {
        if (!ids.length) return false
        try {
          const response = await fetch('/api/faculty/students/reminders', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ studentIds: ids }),
          })
          const result = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(result.error ?? 'Could not send internship reminders.')
          setReminders((r) => ({ ...r, ...Object.fromEntries(ids.map((id) => [id, TODAY])) }))
          return true
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Could not send internship reminders.')
          return false
        }
      },
      opportunities,
      saveOpportunity: (o) =>
        setOpportunities((list) => (list.some((x) => x.id === o.id) ? list.map((x) => (x.id === o.id ? o : x)) : [o, ...list])),
      updateOpportunity: (id, patch) => setOpportunities((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x))),
      duplicateOpportunity: (id) => {
        const src = opportunities.find((o) => o.id === id)
        if (!src) return
        const draft: Opportunity = { ...src, id: '', role: `${src.role} (copy)`, status: 'Draft', interested: [], postedOn: TODAY }
        return fetch('/api/faculty/opportunities', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(draft),
        }).then(async (response) => {
          const result = await response.json()
          if (!response.ok) throw new Error(result.error ?? 'Could not duplicate opportunity.')
          const copy = result.opportunity as Opportunity
          setOpportunities((list) => [copy, ...list])
          return copy
        })
      },
      requests,
      updateRequest: (id, patch) => setRequests((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r))),
      replyRequest: (id, text) =>
        setRequests((list) =>
          list.map((r) =>
            r.id === id
              ? { ...r, status: r.status === 'New' ? 'In progress' : r.status, thread: [...r.thread, { by: facultyAccount.name, text, date: TODAY, faculty: true }] }
              : r,
          ),
        ),
      announcements,
      addAnnouncement: (a) => setAnnouncements((list) => [a, ...list]),
      verifications,
      decide: (ids, status, note) =>
        setVerifications((list) =>
          list.map((v) =>
            ids.includes(v.id)
              ? {
                  ...v,
                  status,
                  decidedBy: facultyAccount.name,
                  decidedOn: TODAY,
                  note: note || undefined,
                  audit: [
                    ...v.audit,
                    {
                      action: status === 'Verified' ? 'Verified' : status === 'Rejected' ? 'Rejected' : 'Additional proof requested',
                      by: facultyAccount.name,
                      date: TODAY,
                      note: note || undefined,
                      status,
                    },
                  ],
                }
              : v,
          ),
        ),
    }),
    [students, reminders, opportunities, requests, announcements, verifications],
  )

  return <FacultyStoreContext.Provider value={value}>{children}</FacultyStoreContext.Provider>
}

export function useFacultyStore() {
  const ctx = useContext(FacultyStoreContext)
  if (!ctx) throw new Error('useFacultyStore must be used inside FacultyStoreProvider')
  return ctx
}
