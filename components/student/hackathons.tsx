'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import { CalendarDays, ExternalLink, MapPin, Trophy, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PageHeader, Panel } from '@/components/shared'
import type { Hackathon } from '@/lib/hackathons'

function dateLabel(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function rupees(value: number | null) {
  if (value === null) return null
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)
}

export function StudentHackathons() {
  const [hackathons, setHackathons] = useState<Hackathon[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    void fetch('/api/student/hackathons', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Unable to load hackathons.')
        return result as { hackathons: Hackathon[] }
      })
      .then((result) => {
        if (active) setHackathons(result.hackathons)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to load hackathons.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const today = new Date().toISOString().slice(0, 10)
  const orderedHackathons = useMemo(() => [...hackathons].sort((a, b) => {
    const aCompleted = a.registrationDeadline < today
    const bCompleted = b.registrationDeadline < today
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1
    return aCompleted
      ? b.registrationDeadline.localeCompare(a.registrationDeadline)
      : a.registrationDeadline.localeCompare(b.registrationDeadline)
  }), [hackathons, today])

  return (
    <>
      <PageHeader
        title="Hackathons"
        description="Explore upcoming hackathons and innovation events posted by faculty."
      />

      {loading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading hackathons…</p>
      ) : orderedHackathons.length ? (
        <div className="flex flex-col gap-4">
          {orderedHackathons.map((hackathon, index) => {
            const completed = hackathon.registrationDeadline < today
            const previousCompleted = index > 0 ? orderedHackathons[index - 1].registrationDeadline < today : null
            const registrationClosed = hackathon.registrationDeadline < today
            return (
              <Fragment key={hackathon.id}>
                {completed !== previousCompleted && (
                  <h2 className="mt-2 border-b pb-2 text-lg font-semibold first:mt-0">
                    {completed ? 'Completed hackathons' : 'Upcoming hackathons'}
                  </h2>
                )}
                <Panel
                  className={`${hackathon.backgroundImageUrl ? 'relative isolate overflow-hidden bg-transparent p-0' : ''} ${completed ? 'bg-muted/60' : ''}`}
                >
                {hackathon.backgroundImageUrl && (
                  <>
                    <img
                      src={hackathon.backgroundImageUrl}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 size-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-slate-950/40" aria-hidden="true" />
                  </>
                )}
                <article className={`relative z-10 flex flex-col gap-4 ${hackathon.backgroundImageUrl ? 'p-5 text-white drop-shadow-sm' : ''}`}>
                  <header className="flex flex-col gap-1">
                    <p className={`text-xs font-medium uppercase tracking-wide ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-primary'}`}>{hackathon.organizer}</p>
                    <h2 className="text-xl font-semibold">{hackathon.title}</h2>
                    <p className={`text-sm ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-muted-foreground'}`}>
                      {hackathon.description}
                    </p>
                  </header>

                  <div className="grid gap-3 text-sm sm:grid-cols-2">
                    <p className="flex items-start gap-2">
                      <CalendarDays className={`mt-0.5 size-4 shrink-0 ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-primary'}`} aria-hidden="true" />
                      <span>
                        <strong>Event:</strong> {dateLabel(hackathon.eventDate)}
                        <br />
                        <strong>Registration deadline:</strong> {dateLabel(hackathon.registrationDeadline)}
                      </span>
                    </p>
                    <p className="flex items-start gap-2">
                      <MapPin className={`mt-0.5 size-4 shrink-0 ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-primary'}`} aria-hidden="true" />
                      <span><strong>Venue:</strong> {hackathon.venue}</span>
                    </p>
                    {hackathon.audience && (
                      <p className="flex items-start gap-2">
                        <Users className={`mt-0.5 size-4 shrink-0 ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-primary'}`} aria-hidden="true" />
                        <span><strong>Who can join:</strong> {hackathon.audience}</span>
                      </p>
                    )}
                    {(hackathon.maxTeamSize !== null || hackathon.cashPrize !== null) && (
                      <p className="flex items-start gap-2">
                        <Trophy className={`mt-0.5 size-4 shrink-0 ${hackathon.backgroundImageUrl ? 'text-white/80' : 'text-primary'}`} aria-hidden="true" />
                        <span>
                          {hackathon.maxTeamSize !== null && <><strong>Team size:</strong> Up to {hackathon.maxTeamSize}<br /></>}
                          {hackathon.cashPrize !== null && <><strong>Cash prizes:</strong> {rupees(hackathon.cashPrize)}</>}
                        </span>
                      </p>
                    )}
                  </div>

                  {(hackathon.grantDetails || hackathon.supportDetails || hackathon.registrationFee !== null || hackathon.expoFee !== null) && (
                    <div className={`grid gap-2 rounded-lg p-3 text-sm sm:grid-cols-2 ${hackathon.backgroundImageUrl ? 'bg-white/10' : 'bg-muted/50'}`}>
                      {hackathon.grantDetails && <p><strong>Grants:</strong> {hackathon.grantDetails}</p>}
                      {hackathon.supportDetails && <p><strong>Support:</strong> {hackathon.supportDetails}</p>}
                      {hackathon.registrationFee !== null && <p><strong>Hackathon fee:</strong> {rupees(hackathon.registrationFee)} per team</p>}
                      {hackathon.expoFee !== null && <p><strong>Expo fee:</strong> {rupees(hackathon.expoFee)} per team</p>}
                    </div>
                  )}

                  {hackathon.callToAction && <p className="text-sm font-medium">{hackathon.callToAction}</p>}

                  <div className={`flex flex-wrap items-center gap-3 border-t pt-3 ${hackathon.backgroundImageUrl ? 'border-white/30' : ''}`}>
                    {registrationClosed ? (
                      <span className={`rounded-md px-3 py-2 text-sm ${hackathon.backgroundImageUrl ? 'bg-white/15 text-white/80' : 'bg-muted text-muted-foreground'}`}>Registration closed</span>
                    ) : (
                      <a
                        className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                        href={hackathon.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Register your team <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
                    )}
                    {hackathon.problemStatementsUrl && (
                      <a className={`text-sm hover:underline ${hackathon.backgroundImageUrl ? 'text-white/90' : 'text-primary'}`} href={hackathon.problemStatementsUrl} target="_blank" rel="noopener noreferrer">
                        Problem statements
                      </a>
                    )}
                    {hackathon.eventWebsiteUrl && (
                      <a className={`text-sm hover:underline ${hackathon.backgroundImageUrl ? 'text-white/90' : 'text-primary'}`} href={hackathon.eventWebsiteUrl} target="_blank" rel="noopener noreferrer">
                        Event website
                      </a>
                    )}
                    {(hackathon.contactPhone || hackathon.contactEmail) && (
                      <span className={`text-xs ${hackathon.backgroundImageUrl ? 'text-white/75' : 'text-muted-foreground'}`}>
                        Contact: {hackathon.contactPhone}
                        {hackathon.contactPhone && hackathon.contactEmail ? ' · ' : ''}
                        {hackathon.contactEmail}
                      </span>
                    )}
                  </div>
                </article>
                </Panel>
              </Fragment>
            )
          })}
        </div>
      ) : (
        <Panel>
          <div className="rounded-lg border border-dashed p-8 text-center">
            <p className="font-medium">No upcoming hackathons posted</p>
            <p className="mt-1 text-sm text-muted-foreground">Faculty-published events will appear here.</p>
          </div>
        </Panel>
      )}
    </>
  )
}
