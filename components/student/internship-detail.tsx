'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, CircleAlert, ExternalLink } from 'lucide-react'
import { Chip, MatchRing, Panel, SourceBadge } from '@/components/shared'
import { useStudentAccount } from '@/components/student/student-account-provider'
import { daysUntil, formatDate, internships, type Internship } from '@/lib/data'
import { formatInternshipDescription } from '@/lib/format-internship-description'
import type { View } from '@/components/app-shell'

export function InternshipDetail({ id, navigate }: { id: string; navigate: (v: View) => void }) {
  const { account } = useStudentAccount()
  const [internship, setInternship] = useState<Internship | null>(() => internships.find((item) => item.id === id) ?? null)
  const [loading, setLoading] = useState(() => !internships.some((item) => item.id === id))
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    const existing = internships.find((item) => item.id === id)
    if (existing) {
      setInternship(existing)
      setLoadError('')
      setLoading(false)
      return () => { active = false }
    }

    setInternship(null)
    setLoading(true)
    setLoadError('')
    void fetch(`/api/student/internships/${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to load this internship.')
        return result as { internship: Internship }
      })
      .then((result) => {
        if (active) setInternship(result.internship)
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load this internship.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [id])

  if (loading) {
    return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading internship…</p>
  }

  if (!internship) {
    return (
      <>
        <button onClick={() => navigate({ name: 'discover' })} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back to internships
        </button>
        <div className="rounded-xl border bg-card p-8 text-center">
          <h1 className="font-semibold">Internship not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError || 'This internship is no longer available.'}</p>
        </div>
      </>
    )
  }

  const i = internship
  const descriptionSections = formatInternshipDescription(i.description)
  const facts: [string, string][] = [
    ['Duration', i.duration],
    ['Mode', i.mode],
    ['Location', i.location],
    ['Stipend', i.stipend ? `₹${i.stipend.toLocaleString('en-IN')}${i.stipendMax ? `–₹${i.stipendMax.toLocaleString('en-IN')}` : ''}/month` : 'Unpaid'],
    ['Deadline', `${formatDate(i.deadline)} (${daysUntil(i.deadline)} days)`],
  ]

  return (
    <>
      <button onClick={() => navigate({ name: 'discover' })} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to internships
      </button>

      <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:p-6">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-secondary text-lg font-bold text-primary" aria-hidden="true">
          {i.company.slice(0, 2).toUpperCase()}
        </span>
        <div className="flex-1">
          <SourceBadge source={i.source} />
          <h1 className="mt-1.5 text-balance text-2xl font-semibold">{i.role}</h1>
          <p className="text-muted-foreground">{i.company}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Panel title="Required skills">
            {i.skills.length ? (
              <div className="flex flex-wrap gap-2">
                {i.skills.map((skill) => <Chip key={skill}>{skill}</Chip>)}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No specific skills were listed.</p>
            )}
          </Panel>
          <Panel title="Eligibility">
            {i.source === 'Self-Found' ? (
              <p className="text-sm text-muted-foreground">{i.eligibility || 'Open to all active students.'}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {[
                  [`Branches: ${i.branches.join(', ')}`, Boolean(account && i.branches.includes(account.branch))],
                  [`Year of study: ${i.years.map((y) => `${y}${y === 2 ? 'nd' : y === 3 ? 'rd' : 'th'}`).join(', ')}`, Boolean(account && i.years.includes(account.year))],
                  [`Minimum CGPA: ${i.minCgpa}`, account?.cgpa !== null && account?.cgpa !== undefined && account.cgpa >= i.minCgpa],
                ].map(([label, ok]) => (
                  <li key={label as string} className="flex items-center gap-2">
                    {ok ? <CheckCircle2 className="size-4 text-success" aria-label="Eligible" /> : <CircleAlert className="size-4 text-destructive" aria-label="Not eligible" />}
                    {label}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="About the internship">
            {descriptionSections.length ? (
              <div className="flex flex-col gap-5">
                {descriptionSections.map((section, index) => (
                  <section key={`${section.heading}-${index}`} className="flex flex-col gap-2">
                    {section.heading.toLowerCase() !== 'about the internship' && (
                      <h3 className="text-sm font-semibold">{section.heading}</h3>
                    )}
                    {section.paragraphs.map((paragraph, paragraphIndex) => (
                      <p key={paragraphIndex} className="text-pretty text-sm leading-relaxed text-muted-foreground">
                        {paragraph}
                      </p>
                    ))}
                    {section.bullets.length > 0 && (
                      <ul className="ml-5 list-disc space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                        {section.bullets.map((bullet, bulletIndex) => <li key={bulletIndex}>{bullet}</li>)}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No description was provided.</p>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          {i.source === 'Self-Found' ? (
            <Panel title="Faculty verification">
              <p className="text-sm text-muted-foreground">This internship was reviewed and approved by faculty before being published.</p>
            </Panel>
          ) : (
            <Panel title="Why this matches you">
              <div className="mb-4 flex items-center gap-3">
                <MatchRing value={i.match} />
                <p className="text-sm text-muted-foreground">Based on your skills, branch, year, and CGPA.</p>
              </div>
              <ul className="flex flex-col gap-2 text-sm">
                {i.matchReasons.map((r) => (
                  <li key={r} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> {r}
                  </li>
                ))}
                {i.missingSkills.map((s) => (
                  <li key={s} className="flex gap-2 text-muted-foreground">
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /> Missing skill: {s}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Details">
            <dl className="flex flex-col gap-2.5 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {i.link ? (
              <a href={i.link} target="_blank" rel="noreferrer" className="mt-4 flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                Open application link <ExternalLink className="size-3.5" />
              </a>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">No application link was provided.</p>
            )}
          </Panel>
        </div>
      </div>

    </>
  )
}
