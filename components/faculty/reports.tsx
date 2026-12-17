'use client'

import { useEffect, useState } from 'react'
import { BadgeCheck, Clock, Download, FileDown, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Bar, PageHeader, Panel, StatCard, selectClass } from '@/components/shared'
import { td, th } from '@/components/faculty/bits'

const ranges = ['Last 30 days', 'Last 6 months', 'Academic year'] as const
type Range = (typeof ranges)[number]

type ReportData = {
  sectionReport: { section: string; students: number; participated: number; verified: number; pending: number }[]
  domainReport: { label: string; value: number }[]
  companyReport: { label: string; value: number }[]
  stipendReport: { label: string; value: number }[]
  sections: string[]
  hackathonReport: {
    count: number
    internhubAttended: number
    externalAttended: number
    outsideColleges: number
    events: {
      id: string
      title: string
      description: string
      organizer: string
      eventDate: string
      registrationDeadline: string
      venue: string
      audience: string
      cashPrize: number | null
      grantDetails: string
      supportDetails: string
      maxTeamSize: number | null
      registrationFee: number | null
      expoFee: number | null
      registrationUrl: string
      problemStatementsUrl: string
      eventWebsiteUrl: string
      contactPhone: string
      contactEmail: string
      callToAction: string
      status: string
      internhubAttendedCount: number
      externalAttendedCount: number
      collegeBreakdown: {
        collegeName: string
        attendedCount: number
        breakdown: { department: string; year: string; teamCount: number; attendedCount: number }[]
      }[]
    }[]
  }
}

function BarList({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex justify-between gap-2 text-sm">
            <span className="truncate">{i.label}</span>
            <span className="font-medium tabular-nums">{i.value}</span>
          </div>
          <Bar value={(i.value / max) * 100} />
        </li>
      ))}
    </ul>
  )
}

export function FacultyReports() {
  const [range, setRange] = useState<Range>('Last 6 months')
  const [section, setSection] = useState('all')
  const [report, setReport] = useState<ReportData>({
    sectionReport: [],
    domainReport: [],
    companyReport: [],
    stipendReport: [],
    sections: [],
    hackathonReport: { count: 0, internhubAttended: 0, externalAttended: 0, outsideColleges: 0, events: [] },
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const params = new URLSearchParams({ range, section })
    void fetch(`/api/faculty/reports?${params}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load faculty reports.')
        return result as ReportData
      })
      .then((result) => {
        if (active) {
          setReport(result)
          setError('')
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load faculty reports.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [range, section])

  const rows = report.sectionReport
    .filter((r) => section === 'all' || r.section === section)
    .map((r) => ({ ...r }))
  const scale = (list: { label: string; value: number }[]) => list.filter((i) => i.value > 0)

  const students = rows.reduce((n, r) => n + r.students, 0)
  const participated = rows.reduce((n, r) => n + r.participated, 0)
  const verified = rows.reduce((n, r) => n + r.verified, 0)
  const pending = rows.reduce((n, r) => n + r.pending, 0)
  const stipends = scale(report.stipendReport)
  const verifiedPct = verified + pending ? Math.round((verified / (verified + pending)) * 100) : 0
  const scopeLabel = section === 'all' ? 'all-sections' : `section-${section}`

  const exportReport = (kind: 'CSV' | 'PDF') => {
    if (kind === 'CSV') {
      const csvRows = [
        ['Section', 'Students', 'Students with applications', 'Documents verified', 'Documents pending'],
        ...rows.map((row) => [row.section, row.students, row.participated, row.verified, row.pending]),
        ['Hackathon summary', 'Hackathons conducted', report.hackathonReport.count, '', ''],
        ['Hackathon summary', 'Distinct InternHub students participated', report.hackathonReport.internhubAttended, '', ''],
        ['Hackathon summary', 'Outside-student participation entries', report.hackathonReport.externalAttended, '', ''],
        ['Hackathon summary', 'Outside colleges represented', report.hackathonReport.outsideColleges, '', ''],
        [
          'Record type', 'Hackathon', 'Event date', 'Organizer', 'Venue', 'Audience', 'Registration deadline',
          'Cash prize', 'Grant details', 'Support details', 'Max team size', 'Registration fee', 'Expo fee',
          'InternHub student participants', 'Outside-student participation records', 'Status', 'Description', 'Registration URL',
          'Problem statements URL', 'Event website URL', 'Contact phone', 'Contact email', 'Call to action',
          'College', 'Department/course', 'Year of study', 'Teams', 'Participation records',
        ],
        ...report.hackathonReport.events.flatMap((event) => {
          const eventRow = [
            'Hackathon',
            event.title,
            event.eventDate,
            event.organizer,
            event.venue,
            event.audience,
            event.registrationDeadline,
            event.cashPrize ?? '',
            event.grantDetails,
            event.supportDetails,
            event.maxTeamSize ?? '',
            event.registrationFee ?? '',
            event.expoFee ?? '',
            event.internhubAttendedCount,
            event.externalAttendedCount,
            event.status,
            event.description,
            event.registrationUrl,
            event.problemStatementsUrl,
            event.eventWebsiteUrl,
            event.contactPhone,
            event.contactEmail,
            event.callToAction,
            '',
            '',
            '',
            '',
          ]
          const collegeRows = event.collegeBreakdown.flatMap((college) => [
            [
              'College participation',
              event.title,
              event.eventDate,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              college.collegeName,
              '',
              '',
              '',
              college.attendedCount,
            ],
            ...college.breakdown.map((detail) => [
              'Department/year participation',
              event.title,
              event.eventDate,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              college.collegeName,
              detail.department,
              detail.year,
              detail.teamCount,
              detail.attendedCount,
            ]),
          ])
          return [eventRow, ...collegeRows]
        }),
      ]
      const csv = csvRows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `internship-report-${scopeLabel}.csv`
      link.click()
      URL.revokeObjectURL(url)
      toast.success('CSV export ready', { description: link.download })
      return
    }
    window.print()
  }

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        description="Track internship applications, student document reviews, and hackathon participation."
        actions={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button className="w-full sm:w-auto" variant="outline" onClick={() => exportReport('CSV')}><Download /> Export CSV</Button>
            <Button className="w-full sm:w-auto" variant="outline" onClick={() => exportReport('PDF')}><FileDown /> Export PDF</Button>
          </div>
        }
      />
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      {loading && <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Loading live department reports…</p>}

      <div className="grid grid-cols-2 gap-2 sm:flex">
        <select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value as Range)} className={`${selectClass} sm:w-64`}>
          {ranges.map((r) => <option key={r}>{r}</option>)}
        </select>
        <select aria-label="Section" value={section} onChange={(e) => setSection(e.target.value)} className={`${selectClass} sm:w-44`}>
          <option value="all">All sections</option>
          {report.sections.map((s) => <option key={s} value={s}>Section {s}</option>)}
        </select>
      </div>
      <p className="text-xs text-muted-foreground">
        Date range and section filter internship and document metrics. Hackathon figures cover the whole college and use event dates.
      </p>

      <Panel title="College-wide hackathon participation">
        <p className="mb-4 text-xs text-muted-foreground">
          Published hackathons held during the selected period. InternHub students are counted once across events; outside-student totals count participation records.
        </p>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Hackathons held</p><p className="mt-1 text-xl font-semibold">{report.hackathonReport.count}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">InternHub students who participated</p><p className="mt-1 text-xl font-semibold">{report.hackathonReport.internhubAttended}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Outside-student participation records</p><p className="mt-1 text-xl font-semibold">{report.hackathonReport.externalAttended}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Outside colleges represented</p><p className="mt-1 text-xl font-semibold">{report.hackathonReport.outsideColleges}</p></div>
        </div>
        {report.hackathonReport.events.length ? (
          <ul className="flex flex-col gap-3">
            {report.hackathonReport.events.map((event) => {
              const details: [string, string | number | null][] = [
                ['Description', event.description],
                ['Registration deadline', new Date(`${event.registrationDeadline}T00:00:00`).toLocaleDateString('en-IN')],
                ['Audience', event.audience],
                ['Cash prize', event.cashPrize === null ? null : `Rs. ${event.cashPrize.toLocaleString('en-IN')}`],
                ['Grant details', event.grantDetails],
                ['Support details', event.supportDetails],
                ['Maximum team size', event.maxTeamSize],
                ['Registration fee', event.registrationFee === null ? null : `Rs. ${event.registrationFee.toLocaleString('en-IN')}`],
                ['Expo fee', event.expoFee === null ? null : `Rs. ${event.expoFee.toLocaleString('en-IN')}`],
                ['Status', event.status],
                ['Contact phone', event.contactPhone],
                ['Contact email', event.contactEmail],
                ['Call to action', event.callToAction],
              ]
              return (
                <li key={event.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{event.title}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {new Date(`${event.eventDate}T00:00:00`).toLocaleDateString('en-IN')} · {event.organizer} · {event.venue}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <span>InternHub participants: <strong>{event.internhubAttendedCount}</strong></span>
                      <span>Outside-student participation records: <strong>{event.externalAttendedCount}</strong></span>
                    </div>
                  </div>
                  {event.collegeBreakdown.length > 0 ? (
                    <div className="mt-3">
                      <h4 className="text-xs font-semibold">Participation by outside college</h4>
                      <ul className="mt-1 flex flex-col gap-2 text-xs text-muted-foreground">
                        {event.collegeBreakdown.map((college) => (
                          <li key={college.collegeName}>
                            <span className="font-medium text-foreground">{college.collegeName}: {college.attendedCount} participation records</span>
                            <ul className="ml-3 mt-1 flex flex-col gap-1">
                              {college.breakdown.map((detail) => (
                                <li key={`${detail.department}-${detail.year}`}>
                                  {detail.department} · {detail.year} · {detail.teamCount} teams · {detail.attendedCount} participation records
                                </li>
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : <p className="mt-3 text-xs text-muted-foreground">No outside-college participation recorded.</p>}
                  <details className="mt-3 rounded-md bg-muted/40 px-3 py-2">
                    <summary className="cursor-pointer text-xs font-medium">More event details</summary>
                    <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                      {details.map(([label, value]) => (
                        <div key={label}>
                          <dt className="font-medium">{label}</dt>
                          <dd className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                            {value === null || value === '' ? '—' : value}
                          </dd>
                        </div>
                      ))}
                      <div>
                        <dt className="font-medium">Registration URL</dt>
                        <dd className="mt-0.5">{event.registrationUrl ? <a className="text-primary underline" href={event.registrationUrl} target="_blank" rel="noreferrer">Open registration</a> : '—'}</dd>
                      </div>
                      <div>
                        <dt className="font-medium">Problem statements</dt>
                        <dd className="mt-0.5">{event.problemStatementsUrl ? <a className="text-primary underline" href={event.problemStatementsUrl} target="_blank" rel="noreferrer">Open link</a> : '—'}</dd>
                      </div>
                      <div>
                        <dt className="font-medium">Event website</dt>
                        <dd className="mt-0.5">{event.eventWebsiteUrl ? <a className="text-primary underline" href={event.eventWebsiteUrl} target="_blank" rel="noreferrer">Open website</a> : '—'}</dd>
                      </div>
                    </dl>
                  </details>
                </li>
              )
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No completed hackathons in this date range.</p>}
      </Panel>

      <section aria-labelledby="department-report-summary" className="space-y-3">
        <div>
          <h2 id="department-report-summary" className="text-lg font-semibold">Internship and document summary</h2>
          <p className="mt-1 text-sm text-muted-foreground">Counts for the selected date range and section.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Students with internship applications" value={students ? participated : '—'} hint={students ? `Out of ${students} students · ${Math.round((participated / students) * 100)}%` : 'No student records'} progress={students ? Math.round((participated / students) * 100) : undefined} icon={<Users className="size-4" />} />
          <StatCard label="Documents verified" value={students ? verified : '—'} hint="Offer letters, certificates, and other documents" icon={<BadgeCheck className="size-4" />} />
          <StatCard label="Documents awaiting review" value={students ? pending : '—'} hint="Currently marked pending" icon={<Clock className="size-4" />} />
          <StatCard label="Verification completion" value={students ? `${verifiedPct}%` : '—'} hint={`${verified} verified out of ${verified + pending} verified or pending documents`} icon={<BadgeCheck className="size-4" />} />
        </div>
      </section>

      <section aria-labelledby="section-report-heading" className="space-y-3">
        <div>
          <h2 id="section-report-heading" className="text-lg font-semibold">Internship applications and document reviews by section</h2>
          <p className="mt-1 text-sm text-muted-foreground">A student is counted as having participated when they submitted at least one internship application during the selected period. Verified and pending are document counts.</p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Section breakdown" className="lg:col-span-2">
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-y bg-muted/40">
                <tr>
                  <th className={`${th} pl-5`}>Section</th>
                  <th className={`${th} text-right`}>Students</th>
                  <th className={`${th} text-right`}>Students with applications</th>
                  <th className={th}>Application rate</th>
                  <th className={`${th} text-right`}>Documents verified</th>
                  <th className={`${th} pr-5 text-right`}>Documents pending</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => {
                  const rate = Math.round((r.participated / r.students) * 100)
                  return (
                    <tr key={r.section}>
                      <td className={`${td} pl-5 font-medium`}>{r.section}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.students}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.participated}</td>
                      <td className={td}>
                        <div className="flex w-36 items-center gap-2">
                          <Bar value={rate} tone={rate >= 75 ? 'success' : rate >= 50 ? 'primary' : 'warning'} />
                          <span className="w-9 text-xs tabular-nums">{rate}%</span>
                        </div>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{r.verified}</td>
                      <td className={`${td} pr-5 text-right tabular-nums`}>{r.pending}</td>
                    </tr>
                  )
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={6} className={`${td} py-8 text-center text-muted-foreground`}>No report records are available.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Document review status">
          <p className="mb-3 text-xs text-muted-foreground">Shows only offer letters, certificates, and other documents. Other statuses are not included in this comparison.</p>
          {report.sectionReport.length === 0 ? (
            <p className="text-sm text-muted-foreground">No report records are available.</p>
          ) : (
            <>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`${verified} verified, ${pending} pending`}>
            <div className="h-full bg-success" style={{ width: `${verifiedPct}%` }} />
            <div className="h-full bg-warning" style={{ width: `${100 - verifiedPct}%` }} />
          </div>
          <dl className="mt-4 flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between"><dt className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-success" aria-hidden="true" /> Verified documents</dt><dd className="font-medium tabular-nums">{verified}</dd></div>
            <div className="flex items-center justify-between"><dt className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-warning" aria-hidden="true" /> Pending documents</dt><dd className="font-medium tabular-nums">{pending}</dd></div>
          </dl>
            </>
          )}
        </Panel>
      </div>
      </section>

      <section aria-labelledby="internship-insights-heading" className="space-y-3">
        <div>
          <h2 id="internship-insights-heading" className="text-lg font-semibold">Internship and student profile insights</h2>
          <p className="mt-1 text-sm text-muted-foreground">Application breakdowns use the selected date range and section. Preferred domains reflect current student profiles.</p>
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Panel title="Students by preferred domain">{report.domainReport.length ? <BarList items={scale(report.domainReport)} /> : <p className="text-sm text-muted-foreground">No preferred-domain information is available for this section.</p>}</Panel>
          <Panel title="Internship applications by company">{report.companyReport.length ? <BarList items={scale(report.companyReport)} /> : <p className="text-sm text-muted-foreground">No internship applications for this period.</p>}</Panel>
          <Panel title="Applications by stipend range">
            <p className="mb-3 text-xs text-muted-foreground">Number of applications in each stipend range, using the listed stipend or maximum stipend.</p>
            {stipends.length ? <BarList items={stipends} /> : <p className="text-sm text-muted-foreground">No applications with stipend information for this period.</p>}
          </Panel>
        </div>
      </section>
    </>
  )
}
