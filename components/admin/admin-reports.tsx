'use client'

import { useEffect, useState } from 'react'
import { BriefcaseBusiness, CalendarCheck, CheckCircle2, FileDown, FileText, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Bar, Panel, StatCard } from '@/components/shared'
import { FilterSelect, downloadFile } from '@/components/admin/admin-bits'
import { useAdmin } from '@/components/admin/admin-store'

const RANGES: [string, string][] = [['30', 'Last 30 days'], ['sem', 'Last 6 months'], ['ay', 'Academic year']]
type ReportItem = { label: string; value: number; max?: number; note?: string }
type EventReport = {
  contestsConducted: number
  scheduledActivitiesConducted: number
  scheduledInterested: number
  scheduledAttended: number
  events: { id: string; type: string; title: string; date: string; organizer: string; interestedCount: number; attendedCount: number }[]
}
type AdminReportData = {
  metrics: {
    internshipApplications: number
    successfulInternshipStudents: number
    verifiedDocuments: number
    averageVerificationDays: number
  }
  byBranch: ReportItem[]
  byYear: ReportItem[]
  companies: ReportItem[]
  domains: ReportItem[]
  turnaround: ReportItem[]
  sourceBreakdown: ReportItem[]
  skillGaps: { skill: string; demand: number; supply: number }[]
  eventReport: EventReport
}

const emptyReport: AdminReportData = {
  metrics: {
    internshipApplications: 0,
    successfulInternshipStudents: 0,
    verifiedDocuments: 0,
    averageVerificationDays: 0,
  },
  byBranch: [],
  byYear: [],
  companies: [],
  domains: [],
  turnaround: [],
  sourceBreakdown: [],
  skillGaps: [],
  eventReport: {
    contestsConducted: 0,
    scheduledActivitiesConducted: 0,
    scheduledInterested: 0,
    scheduledAttended: 0,
    events: [],
  },
}

function BarList({ items, suffix = '', tone }: { items: { label: string; value: number; max?: number; note?: string }[]; suffix?: string; tone?: 'primary' | 'success' | 'warning' }) {
  const max = Math.max(1, ...items.map((i) => i.max ?? i.value))
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[96px_1fr_72px] items-center gap-3 text-sm">
          <span className="truncate font-medium" title={i.label}>{i.label}</span>
          <Bar value={(i.value / (i.max ?? max)) * 100} tone={tone} />
          <span className="text-right text-xs tabular-nums text-muted-foreground">{i.note ?? `${i.value.toLocaleString('en-IN')}${suffix}`}</span>
        </li>
      ))}
    </ul>
  )
}

export function Reports() {
  const { log, branches } = useAdmin()
  const [range, setRange] = useState('ay')
  const [branch, setBranch] = useState('All')
  const [report, setReport] = useState<AdminReportData>(emptyReport)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const positiveSkillGaps = report.skillGaps
    .filter((skill) => skill.demand > skill.supply)
    .map((skill) => ({ label: skill.skill, value: skill.demand - skill.supply, max: 100, note: `Gap ${skill.demand - skill.supply}%` }))

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ range, branch })
    setLoading(true)
    void fetch(`/api/admin/reports?${params}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load reports.')
        return result as AdminReportData
      })
      .then((result) => {
        if (!active) return
        setReport(result)
        setError('')
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load reports.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [range, branch])

  function exportCsv() {
    const rows = [
      ['Report', 'Label', 'Value', 'Details'],
      ['Internship applications', 'Total applications', report.metrics.internshipApplications, 'Applications created in the selected date range'],
      ['Internship outcomes', 'Students selected or completed', report.metrics.successfulInternshipStudents, 'Distinct students with a selected or completed application submitted during the period'],
      ['Verification', 'Documents verified', report.metrics.verifiedDocuments, 'Documents verified in the selected date range'],
      ['Verification', 'Average turnaround days', report.metrics.averageVerificationDays, 'Average time from document submission to verification'],
      ...report.byBranch.map((r) => ['Successful internship participation by branch', r.label, r.value, r.note ?? '']),
      ...report.byYear.map((r) => ['Successful internship participation by year', r.label, r.value, r.note ?? '']),
      ...report.companies.map((r) => ['Internship applications by company', r.label, r.value, r.note ?? '']),
      ...report.domains.map((r) => ['Internship applications by domain', r.label, r.value, r.note ?? '']),
      ...report.turnaround.map((r) => ['Turnaround (days)', r.label, r.value, r.note ?? '']),
      ...report.sourceBreakdown.map((r) => ['Applications by source', r.label, r.value, r.note ?? '']),
      ...report.skillGaps.map((s) => ['Skill gap (%)', s.skill, s.demand - s.supply, `Demand ${s.demand}%, supply ${s.supply}%`]),
      ...report.eventReport.events.map((event) => [
        event.type,
        event.title,
        event.date.slice(0, 10),
        `Organizer: ${event.organizer}; interested: ${event.type === 'Contest' ? 'not tracked' : event.interestedCount}; attended: ${event.attendedCount}`,
      ]),
    ]
    downloadFile(`internhub-report-${range}-${branch}.csv`, rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'))
    log('Exported report', 'Settings', `CSV · ${RANGES.find((r) => r[0] === range)?.[1]} · ${branch}`)
    toast.success('CSV exported')
  }

  return (
    <>
      {loading && <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Loading live platform reports…</p>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <FilterSelect label="Date range" value={range} onChange={setRange} options={RANGES} />
          <FilterSelect label="Branch" value={branch} onChange={setBranch} options={['All', ...branches.map(({ code, name }) => [code, name] as [string, string])]} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportCsv}><FileDown /> Export CSV</Button>
          <Button variant="outline" onClick={() => { log('Exported report', 'Settings', 'PDF'); window.print() }}><FileText /> Export PDF</Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Date range applies to reported activity. Branch filter applies to internship and verification metrics; campus activities are college-wide.
      </p>

      <section aria-labelledby="report-overview-heading" className="space-y-3">
        <h2 id="report-overview-heading" className="text-lg font-semibold">At a glance</h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label="Internship applications" value={report.metrics.internshipApplications} hint="Submitted in this period" icon={<BriefcaseBusiness className="size-4" />} />
          <StatCard label="Students selected or completed" value={report.metrics.successfulInternshipStudents} hint="Distinct students" icon={<CheckCircle2 className="size-4" />} />
          <StatCard label="Documents verified" value={report.metrics.verifiedDocuments} hint="Verified in this period" icon={<ShieldCheck className="size-4" />} />
          <StatCard label="Average verification time" value={report.metrics.verifiedDocuments ? `${report.metrics.averageVerificationDays} days` : '—'} hint="From submission to verification" icon={<CalendarCheck className="size-4" />} />
        </div>
      </section>

      <section aria-labelledby="internship-reports-heading" className="space-y-4">
        <div>
          <h2 id="internship-reports-heading" className="text-lg font-semibold">Internship outcomes</h2>
          <p className="mt-1 text-sm text-muted-foreground">Applications, student outcomes, and where opportunities are coming from.</p>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Students selected or completed, by branch">
            <p className="mb-3 text-xs text-muted-foreground">Share of active students in each branch with at least one selected or completed internship application during the period.</p>
            {report.byBranch.length ? <BarList items={report.byBranch} tone="success" /> : <p className="text-sm text-muted-foreground">No branch internship records for this period.</p>}
          </Panel>
          <Panel title="Students selected or completed, by year">
            <p className="mb-3 text-xs text-muted-foreground">Share of active students in each year with at least one selected or completed internship application during the period.</p>
            {report.byYear.length ? <BarList items={report.byYear} tone="success" /> : <p className="text-sm text-muted-foreground">No year-level internship records for this period.</p>}
          </Panel>
          <Panel title="Applications by company">
            <p className="mb-3 text-xs text-muted-foreground">Number of internship applications submitted to each company.</p>
            {report.companies.length ? <BarList items={report.companies} /> : <p className="text-sm text-muted-foreground">No company application records for this period.</p>}
          </Panel>
          <Panel title="Applications by student domain">
            <p className="mb-3 text-xs text-muted-foreground">Applications grouped by the student’s preferred domain.</p>
            {report.domains.length ? <BarList items={report.domains} /> : <p className="text-sm text-muted-foreground">No domain-level application records for this period.</p>}
          </Panel>
          <Panel title="Applications by source">
            <p className="mb-3 text-xs text-muted-foreground">Compare self-found, college-posted, and referred opportunities.</p>
            {report.sourceBreakdown.length ? <BarList items={report.sourceBreakdown} /> : <p className="text-sm text-muted-foreground">No internship applications for this period.</p>}
          </Panel>
        </div>
      </section>

      <section aria-labelledby="campus-activity-heading" className="space-y-4">
        <div>
          <h2 id="campus-activity-heading" className="text-lg font-semibold">Campus contests and activities</h2>
          <p className="mt-1 text-sm text-muted-foreground">College-wide event counts and scheduled activity engagement. Casual meetups are excluded.</p>
        </div>
      <Panel title="Conducted during this period">
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Contests conducted</p><p className="mt-1 text-xl font-semibold">{report.eventReport.contestsConducted}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Scheduled activities conducted</p><p className="mt-1 text-xl font-semibold">{report.eventReport.scheduledActivitiesConducted}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Unique students interested in activities</p><p className="mt-1 text-xl font-semibold">{report.eventReport.scheduledInterested}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Unique students attending activities</p><p className="mt-1 text-xl font-semibold">{report.eventReport.scheduledAttended}</p></div>
        </div>
        {report.eventReport.events.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-y bg-muted/40">
                <tr><th className="p-2">Type</th><th className="p-2">Event</th><th className="p-2">Date</th><th className="p-2">Organizer</th><th className="p-2 text-right">Interested (activities only)</th><th className="p-2 text-right">Attended</th></tr>
              </thead>
              <tbody className="divide-y">
                {report.eventReport.events.map((event) => (
                  <tr key={`${event.type}-${event.id}`}>
                    <td className="p-2">{event.type}</td>
                    <td className="p-2 font-medium">{event.title}</td>
                    <td className="p-2">{new Date(`${event.date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')}</td>
                    <td className="p-2">{event.organizer}</td>
                    <td className="p-2 text-right tabular-nums">{event.type === 'Contest' ? '—' : event.interestedCount}</td>
                    <td className="p-2 text-right tabular-nums">{event.attendedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">No completed contests or scheduled activities in this period.</p>}
      </Panel>
      </section>

      <section aria-labelledby="verification-heading" className="space-y-4">
        <div>
          <h2 id="verification-heading" className="text-lg font-semibold">Verification performance</h2>
          <p className="mt-1 text-sm text-muted-foreground">Review speed for completed document verifications, grouped by faculty reviewer.</p>
        </div>
        <Panel title="Verification turnaround by faculty">
          {report.turnaround.length ? <BarList items={report.turnaround} tone="warning" /> : <p className="text-sm text-muted-foreground">No verified reviews for this period.</p>}
          <p className="mt-3 text-xs text-muted-foreground">Target service level: 3 days. Lower turnaround is better.</p>
        </Panel>
      </section>

      <section aria-labelledby="opportunity-planning-heading" className="space-y-4">
        <div>
          <h2 id="opportunity-planning-heading" className="text-lg font-semibold">Opportunity planning</h2>
          <p className="mt-1 text-sm text-muted-foreground">Compare skills requested by active internship listings with skills students report in their profiles.</p>
        </div>
        <Panel title="Skills in demand but underrepresented">
          {positiveSkillGaps.length ? <BarList items={positiveSkillGaps} tone="warning" /> : <p className="text-sm text-muted-foreground">No unmet skill-demand records are available.</p>}
        </Panel>
      </section>
    </>
  )
}
