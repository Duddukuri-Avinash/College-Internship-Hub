'use client'

import { useEffect, useState } from 'react'
import { FileDown, FileText, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Bar, Panel, selectClass } from '@/components/shared'
import { Switch, Field } from '@/components/student/form-bits'
import { FilterSelect, downloadFile } from '@/components/admin/admin-bits'
import { useAdmin } from '@/components/admin/admin-store'
import { BRANCHES } from '@/lib/admin-data'
import { branchName } from '@/lib/branches'

const RANGES: [string, string][] = [['30', 'Last 30 days'], ['sem', 'This semester'], ['ay', 'Academic year']]
const REPORT_NAMES = ['Participation by branch', 'Participation by year', 'Participation by company', 'Participation by domain', 'Verification turnaround by faculty', 'Self-found vs college-posted', 'Top skill gaps']

type ReportItem = { label: string; value: number; max?: number; note?: string }
type AdminReportData = {
  byBranch: ReportItem[]
  byYear: ReportItem[]
  companies: ReportItem[]
  domains: ReportItem[]
  turnaround: ReportItem[]
  sourceBreakdown: ReportItem[]
  skillGaps: { skill: string; demand: number; supply: number }[]
}

const emptyReport: AdminReportData = {
  byBranch: [],
  byYear: [],
  companies: [],
  domains: [],
  turnaround: [],
  sourceBreakdown: [],
  skillGaps: [],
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
  const { scheduled, setScheduled, log } = useAdmin()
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
      ...report.byBranch.map((r) => ['Participation by branch', r.label, r.value, r.note ?? '']),
      ...report.byYear.map((r) => ['Participation by year', r.label, r.value, r.note ?? '']),
      ...report.companies.map((r) => ['Participation by company', r.label, r.value, r.note ?? '']),
      ...report.domains.map((r) => ['Participation by domain', r.label, r.value, r.note ?? '']),
      ...report.turnaround.map((r) => ['Turnaround (days)', r.label, r.value, r.note ?? '']),
      ...report.sourceBreakdown.map((r) => ['Applications by source', r.label, r.value, r.note ?? '']),
      ...report.skillGaps.map((s) => ['Skill gap (%)', s.skill, s.demand - s.supply, `Demand ${s.demand}%, supply ${s.supply}%`]),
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
          <FilterSelect label="Branch" value={branch} onChange={setBranch} options={['All', ...BRANCHES.map((code) => [code, branchName(code)] as [string, string])]} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportCsv}><FileDown /> Export CSV</Button>
          <Button variant="outline" onClick={() => { log('Exported report', 'Settings', 'PDF'); window.print() }}><FileText /> Export PDF</Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Participation by branch">{report.byBranch.length ? <BarList items={report.byBranch} tone="success" /> : <p className="text-sm text-muted-foreground">No branch participation records for this range.</p>}</Panel>
        <Panel title="Participation by year">{report.byYear.length ? <BarList items={report.byYear} tone="success" /> : <p className="text-sm text-muted-foreground">No year-level participation records for this range.</p>}</Panel>
        <Panel title="Participation by company">{report.companies.length ? <BarList items={report.companies} /> : <p className="text-sm text-muted-foreground">No company application records for this range.</p>}</Panel>
        <Panel title="Participation by domain">{report.domains.length ? <BarList items={report.domains} /> : <p className="text-sm text-muted-foreground">No domain-level application records for this range.</p>}</Panel>
        <Panel title="Verification turnaround by faculty">
          {report.turnaround.length ? <BarList items={report.turnaround} tone="warning" /> : <p className="text-sm text-muted-foreground">No verified reviews for this range.</p>}
          <p className="mt-3 text-xs text-muted-foreground">Target SLA: 3 days. Lower is better.</p>
        </Panel>
        <Panel title="Self-found vs college-posted">
          {report.sourceBreakdown.length ? <BarList items={report.sourceBreakdown} /> : <p className="text-sm text-muted-foreground">No internship applications for this range.</p>}
        </Panel>
        <Panel title="Top skill gaps" className="lg:col-span-2">
          {positiveSkillGaps.length ? <BarList items={positiveSkillGaps} tone="warning" /> : <p className="text-sm text-muted-foreground">No unmet skill-demand records are available.</p>}
        </Panel>
      </div>

      <ScheduledReports scheduled={scheduled} setScheduled={setScheduled} />
    </>
  )
}

function ScheduledReports({ scheduled, setScheduled }: { scheduled: ReturnType<typeof useAdmin>['scheduled']; setScheduled: ReturnType<typeof useAdmin>['setScheduled'] }) {
  const [name, setName] = useState(REPORT_NAMES[0])
  const [freq, setFreq] = useState<'Weekly' | 'Monthly'>('Weekly')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  function add(e: React.FormEvent) {
    e.preventDefault()
    const list = email.split(',').map((x) => x.trim()).filter(Boolean)
    if (!list.length || list.some((x) => !/^\S+@\S+\.\S+$/.test(x))) return setError('Enter one or more valid emails, separated by commas.')
    setScheduled((l) => [...l, { id: `sr${Date.now()}`, name, frequency: freq, recipients: list.join(', '), active: true }])
    toast.success(`${name} scheduled ${freq.toLowerCase()}`)
    setEmail('')
  }

  return (
    <Panel title="Scheduled reports">
      <ul className="mb-5 flex flex-col divide-y rounded-lg border">
        {scheduled.length ? scheduled.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div><p className="font-medium">{s.name}</p><p className="text-xs text-muted-foreground">{s.frequency} email · {s.recipients}</p></div>
            <div className="flex items-center gap-3">
              <Switch checked={s.active} onChange={(v) => { setScheduled((l) => l.map((x) => (x.id === s.id ? { ...x, active: v } : x))); toast.success(v ? 'Schedule resumed' : 'Schedule paused') }} label={`${s.active ? 'Pause' : 'Resume'} ${s.name}`} />
              <Button size="icon" variant="ghost" aria-label={`Delete ${s.name} schedule`} onClick={() => { setScheduled((l) => l.filter((x) => x.id !== s.id)); toast.success('Schedule deleted') }}><Trash2 /></Button>
            </div>
          </li>
        )) : <li className="px-4 py-6 text-center text-sm text-muted-foreground">No scheduled reports yet.</li>}
      </ul>
      <form onSubmit={add} noValidate className="grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end">
        <Field label="Report" htmlFor="sr-name"><select id="sr-name" className={selectClass} value={name} onChange={(e) => setName(e.target.value)}>{REPORT_NAMES.map((n) => <option key={n}>{n}</option>)}</select></Field>
        <Field label="Frequency" htmlFor="sr-freq"><select id="sr-freq" className={selectClass} value={freq} onChange={(e) => setFreq(e.target.value as 'Weekly' | 'Monthly')}><option>Weekly</option><option>Monthly</option></select></Field>
        <Field label="Email to" htmlFor="sr-email" error={error}><Input id="sr-email" type="text" value={email} placeholder="hod.cse@rvrjc.ac.in" onChange={(e) => { setEmail(e.target.value); setError('') }} aria-invalid={!!error || undefined} /></Field>
        <Button type="submit" className={error ? 'sm:mb-5' : ''}><Plus /> Schedule</Button>
      </form>
    </Panel>
  )
}
