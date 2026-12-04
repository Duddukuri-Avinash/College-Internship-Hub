'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, Award, Briefcase, ClipboardCheck, FileText, Megaphone, MessageSquare, Search, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PageHeader, Panel, StatCard, VerifyBadge, Bar } from '@/components/shared'
import { formatDate, type VerifyStatus, COLLEGE } from '@/lib/data'
import type { View } from '@/components/app-shell'

type DashboardVerification = {
  id: string
  type: string
  student: string
  regNo: string
  branch: string
  company: string
  role: string
  submitted: string
  status: VerifyStatus
}

type DashboardData = {
  department: string | null
  students: number
  activeInternships: number
  pendingVerifications: number
  completedInternships: number
  pendingOfferLetters: number
  pendingCertificates: number
  pendingSelfFound: number
  studentRequests: number
  verifications: DashboardVerification[]
  branches: { branch: string; students: number; interning: number }[]
}

export function FacultyDashboard({ navigate }: { navigate: (v: View) => void }) {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let active = true
    void fetch('/api/faculty/dashboard', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load faculty dashboard.')
        return result as DashboardData
      })
      .then((result) => {
        if (active) setDashboard(result)
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(true)
          toast.error(error instanceof Error ? error.message : 'Could not load faculty dashboard.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const actions = [
    { label: 'Offer letters to verify', count: dashboard?.pendingOfferLetters ?? '—', icon: <FileText className="size-4" /> },
    { label: 'Certificates to verify', count: dashboard?.pendingCertificates ?? '—', icon: <Award className="size-4" /> },
    { label: 'Self-found internships', count: dashboard?.pendingSelfFound ?? '—', icon: <Search className="size-4" /> },
    { label: 'Student requests', count: dashboard?.studentRequests ?? '—', icon: <MessageSquare className="size-4" /> },
  ]
  const verifications = dashboard?.verifications ?? []
  const departmentDescription = dashboard
    ? dashboard.department
      ? `${COLLEGE.name} · ${dashboard.department} department records`
      : `${COLLEGE.name} · No department is assigned to this faculty account.`
    : `${COLLEGE.name} · Faculty dashboard data`

  return (
    <>
      <PageHeader
        title="Faculty Dashboard"
        description={departmentDescription}
        actions={
          <Button onClick={() => navigate({ name: 'post-opportunity' })}>
            <Megaphone /> Post College Opportunity
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Students" value={dashboard?.students ?? '—'} hint={dashboard ? 'In your department' : 'Live data'} icon={<Users className="size-4" />} />
        <StatCard label="Active Internships" value={dashboard?.activeInternships ?? '—'} hint={dashboard ? 'In your department' : 'Live data'} icon={<Briefcase className="size-4" />} />
        <StatCard label="Pending Verifications" value={dashboard?.pendingVerifications ?? '—'} hint={dashboard ? 'Awaiting review' : 'Live data'} icon={<ClipboardCheck className="size-4" />} />
        <StatCard label="Completed Internships" value={dashboard?.completedInternships ?? '—'} hint={dashboard ? 'In your department' : 'Live data'} icon={<Award className="size-4" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Faculty Action Center" className="lg:col-span-2" action={<Button variant="ghost" size="sm" onClick={() => navigate({ name: 'verification' })}>Open center <ArrowRight /></Button>}>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            {actions.map((a) => (
              <button key={a.label} onClick={() => navigate({ name: 'verification' })} className="rounded-lg border bg-muted/40 p-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/50">
                <span className="flex size-8 items-center justify-center rounded-md bg-card text-primary">{a.icon}</span>
                <p className="mt-2 text-xl font-semibold tabular-nums">{a.count}</p>
                <p className="text-xs text-muted-foreground">{a.label}</p>
              </button>
            ))}
          </div>
          <ul className="divide-y">
            {verifications.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{v.student} <span className="font-normal text-muted-foreground">· {v.regNo}</span></p>
                  <p className="text-xs text-muted-foreground">{v.type} · {v.company || 'Unlinked document'} · {formatDate(v.submitted)}</p>
                </div>
                <VerifyBadge status={v.status} />
              </li>
            ))}
          </ul>
          {loading && <p className="py-6 text-center text-sm text-muted-foreground">Loading verification records…</p>}
          {loadError && <p className="py-6 text-center text-sm text-destructive">Dashboard data could not be loaded.</p>}
          {!loading && !loadError && verifications.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No verification records are available.</p>}
        </Panel>

        <Panel title="Department participation">
          <ul className="flex flex-col gap-4">
            {(dashboard?.branches ?? []).slice(0, 5).map((b) => {
              const pct = b.students ? Math.round((b.interning / b.students) * 100) : 0
              return (
                <li key={b.branch}>
                  <div className="mb-1 flex justify-between text-sm"><span className="font-medium">{b.branch}</span><span className="tabular-nums text-muted-foreground">{pct}%</span></div>
                  <Bar value={pct} tone={pct > 50 ? 'success' : 'primary'} />
                </li>
              )
            })}
          </ul>
          {loading && <p className="text-sm text-muted-foreground">Loading department records…</p>}
          {loadError && <p className="text-sm text-destructive">Department data could not be loaded.</p>}
          {!loading && !loadError && dashboard?.branches.length === 0 && <p className="text-sm text-muted-foreground">No department records are available.</p>}
        </Panel>
      </div>
    </>
  )
}
