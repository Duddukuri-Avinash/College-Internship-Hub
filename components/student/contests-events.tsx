'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ClipboardCheck, Dumbbell, ExternalLink, Flag, Globe2, Music2, Plus, Search, Trophy, UserRound } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal, PageHeader, Panel } from '@/components/shared'
import { EventAttendanceRoster } from '@/components/shared/event-attendance-roster'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { StudentActivities } from '@/components/student/student-activities'
import type { View } from '@/components/app-shell'
import type { StudentContestsEventsTab } from '@/lib/student-activities'
import { isEventExpired, type StudentEventPostKind } from '@/lib/student-event-posts'
import { activityReportReasons, type ActivityReportReason } from '@/lib/student-activity-moderation'

type StudentEventPost = {
  id: string
  type: StudentEventPostKind
  title: string
  rounds: string | null
  prizes: string | null
  venue: string | null
  teamSize: string | null
  organizerName: string | null
  eventDate: string | null
  registrationUrl: string | null
  posterUrl: string | null
  branchCodes: string[]
  otherCollegesCanParticipate: boolean
  createdAt: string
  attendedCount: number
  isCreator: boolean
  isReported: boolean
}

type StudentEventFeedResponse = {
  posts: StudentEventPost[]
  canPost: boolean
}

const prizeMedals = ['🥇', '🥈', '🥉']

function parseContestRounds(value: string) {
  const rounds: Array<{ heading: string; details: string[] }> = []
  for (const line of value.split(/\r?\n/).map((part) => part.trim()).filter(Boolean)) {
    const heading = line.match(/^(Round\s+\d+)(?:\s*[–-]\s*(.*))?$/i)
    if (heading) {
      rounds.push({
        heading: heading[2] ? `${heading[1]} – ${heading[2].trim()}` : heading[1],
        details: [],
      })
    } else if (rounds.length) {
      rounds[rounds.length - 1].details.push(line)
    } else {
      rounds.push({ heading: '', details: [line] })
    }
  }
  return rounds
}

function TeamMemberIcons({ teamSize }: { teamSize: string }) {
  const memberCount = Number(teamSize.match(/\d+/)?.[0])
  if (!Number.isFinite(memberCount) || memberCount < 1) {
    return <span className="inline-flex items-center gap-2"><span aria-hidden="true">👥</span><span>Team size: {teamSize}</span></span>
  }

  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex items-center" aria-hidden="true">
        <span>👥</span>
        {Array.from({ length: Math.min(Math.max(memberCount - 2, 0), 6) }, (_, index) => (
          <UserRound key={index} className="-ml-1 first:ml-0 size-4" />
        ))}
        {memberCount > 8 && <span className="ml-1 text-xs">+{memberCount - 8}</span>}
      </span>
      <span>Team size: {teamSize}</span>
    </span>
  )
}

export function StudentContestsEvents({
  initialTab = 'contest',
  navigate,
}: {
  initialTab?: StudentContestsEventsTab
  navigate: (view: View) => void
}) {
  const [posts, setPosts] = useState<StudentEventPost[]>([])
  const [canPost, setCanPost] = useState(false)
  const [activeTab, setActiveTab] = useState<StudentContestsEventsTab>(initialTab)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [reportPost, setReportPost] = useState<StudentEventPost | null>(null)
  const [reportReason, setReportReason] = useState<ActivityReportReason>(activityReportReasons[0])
  const [reportDetails, setReportDetails] = useState('')
  const [reportSubmitting, setReportSubmitting] = useState(false)
  const [attendancePost, setAttendancePost] = useState<StudentEventPost | null>(null)
  const [activityAttendancePost, setActivityAttendancePost] = useState<{
    id: string
    title: string
    activityName: string
    startsAt: string
    venue: string
    attendedCount: number
  } | null>(null)

  async function loadPosts() {
    const response = await fetch('/api/student/events', { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? 'Unable to load contests.')
    const feed = result as StudentEventFeedResponse
    setPosts(feed.posts.filter((post) => post.type === 'contest'))
    setCanPost(feed.canPost)
  }

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    let active = true
    void fetch('/api/student/events', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Unable to load contests.')
        return result as StudentEventFeedResponse
      })
      .then((result) => {
        if (active) {
          setPosts(result.posts.filter((post) => post.type === 'contest'))
          setCanPost(result.canPost)
        }
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to load contests.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const visiblePosts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return posts
      .filter((post) => !query || post.title.toLocaleLowerCase().includes(query))
      .sort((a, b) => {
        const aCompleted = isEventExpired(a.eventDate)
        const bCompleted = isEventExpired(b.eventDate)
        if (aCompleted !== bCompleted) return aCompleted ? 1 : -1

        const aDate = a.eventDate ? new Date(`${a.eventDate}T00:00:00`).getTime() : Number.POSITIVE_INFINITY
        const bDate = b.eventDate ? new Date(`${b.eventDate}T00:00:00`).getTime() : Number.POSITIVE_INFINITY
        return aCompleted ? bDate - aDate : aDate - bDate
      })
  }, [posts, search])

  async function submitReport() {
    if (!reportPost) return
    setReportSubmitting(true)
    try {
      const response = await fetch(`/api/student/events/${reportPost.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reportReason, details: reportDetails }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to submit this report.')
      setPosts((current) => current.map((post) => post.id === reportPost.id ? { ...post, isReported: true } : post))
      setReportPost(null)
      setReportDetails('')
      toast.success('Report submitted for administrator review.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to submit this report.')
    } finally {
      setReportSubmitting(false)
    }
  }

  if (attendancePost) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader
          title="Contest participation"
          description={attendancePost.title}
          actions={
            <Button type="button" variant="outline" onClick={() => setAttendancePost(null)}>
              <ArrowLeft /> Back to contests
            </Button>
          }
        />
        {attendancePost.eventDate && (
          <p className="text-sm text-muted-foreground">
            {new Date(`${attendancePost.eventDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        )}
        <Panel>
          <EventAttendanceRoster
            endpoint={`/api/student/events/${attendancePost.id}/attendance`}
            attendedCount={attendancePost.attendedCount}
          />
        </Panel>
      </div>
    )
  }

  if (activityAttendancePost) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader
          title="Activity participation"
          description={`${activityAttendancePost.title} · ${activityAttendancePost.activityName}`}
          actions={
            <Button type="button" variant="outline" onClick={() => setActivityAttendancePost(null)}>
              <ArrowLeft /> Back to activities
            </Button>
          }
        />
        <p className="text-sm text-muted-foreground">
          {new Date(activityAttendancePost.startsAt).toLocaleString('en-IN', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })} · {activityAttendancePost.venue}
        </p>
        <Panel>
          <EventAttendanceRoster
            endpoint={`/api/student/activities/${activityAttendancePost.id}/attendance`}
            attendedCount={activityAttendancePost.attendedCount}
          />
        </Panel>
      </div>
    )
  }

  const searchLabel = activeTab === 'contest' ? 'contests' : `${activeTab} activities`

  return (
    <>
      <PageHeader
        title="Contests & Activities"
        description="Discover contests and connect with students through sports and cultural activities."
      />

      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={`Search ${searchLabel} by title`}
          aria-label={`Search ${searchLabel} by title`}
          className="pl-9"
        />
      </div>

      <div className="flex gap-2 border-b" role="tablist" aria-label="Contests, sports, and cultural activities">
        {(['contest', 'sports', 'cultural'] as const).map((kind) => (
          <button
            key={kind}
            id={`${kind}-tab`}
            type="button"
            role="tab"
            aria-selected={activeTab === kind}
            aria-controls={`${kind}-posts`}
            onClick={() => setActiveTab(kind)}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium capitalize transition-colors ${activeTab === kind ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {kind === 'contest'
              ? <Trophy className="size-4" aria-hidden="true" />
              : kind === 'sports'
                ? <Dumbbell className="size-4" aria-hidden="true" />
                : <Music2 className="size-4" aria-hidden="true" />}
            {kind === 'contest' ? 'Contests' : kind === 'sports' ? 'Sports' : 'Cultural'}
          </button>
        ))}
      </div>

      <div id={`${activeTab}-posts`} role="tabpanel" aria-labelledby={`${activeTab}-tab`}>
        {activeTab === 'contest' ? (
          <section className="mb-8 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Contests</h2>
                <p className="mt-1 text-sm text-muted-foreground">Discover contests shared with your college.</p>
              </div>
              {canPost && <Button onClick={() => navigate({ name: 'post-contest' })}><Plus aria-hidden="true" /> Post contest</Button>}
            </div>
            {loading ? (
              <p className="py-8 text-center text-sm text-muted-foreground" role="status">Loading contests…</p>
            ) : visiblePosts.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visiblePosts.map((post, index) => {
                const completed = isEventExpired(post.eventDate)
                const previousCompleted = index > 0 ? isEventExpired(visiblePosts[index - 1].eventDate) : null
                return (
                <Fragment key={post.id}>
                  {completed !== previousCompleted && (
                    <h3 className="col-span-full mt-2 border-b pb-2 text-lg font-semibold first:mt-0">
                      {completed ? 'Completed contests' : 'Upcoming contests'}
                    </h3>
                  )}
                  <Panel
                    className={`overflow-hidden p-0 ${completed ? 'bg-muted/60' : ''}`}
                  >
                  {post.posterUrl && (
                    <div className={`relative flex w-full items-center justify-center bg-muted p-2 ${isEventExpired(post.eventDate) ? 'grayscale' : ''}`}>
                      {isEventExpired(post.eventDate) && (
                        <Badge variant="secondary" className="absolute left-4 top-4 z-10">Ended</Badge>
                      )}
                      <img
                        src={post.posterUrl}
                        alt={`${post.title} poster`}
                        className={`block h-auto max-h-[75vh] w-auto max-w-full object-contain ${isEventExpired(post.eventDate) ? 'blur-[1px]' : ''}`}
                      />
                    </div>
                  )}
                  <article className={`flex flex-col gap-3 p-4 ${isEventExpired(post.eventDate) ? 'bg-muted/50 grayscale' : ''}`}>
                    {isEventExpired(post.eventDate) && !post.posterUrl && (
                      <Badge variant="secondary" className="w-fit">Ended</Badge>
                    )}
                    <h2 className="text-lg font-semibold">{post.title}</h2>
                    {post.organizerName && <p className="text-sm font-medium text-primary">{post.organizerName}</p>}
                    {post.eventDate && (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <img src="/contest-calendar.svg" alt="" className="size-5 shrink-0" aria-hidden="true" />
                        <span>Event date: {new Date(`${post.eventDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                      </p>
                    )}
                    {post.venue && (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span className="shrink-0" aria-hidden="true">📍</span>
                        <span>Venue: {post.venue}</span>
                      </p>
                    )}
                    {post.teamSize && (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <TeamMemberIcons teamSize={post.teamSize} />
                      </p>
                    )}
                    {post.rounds && (
                      <div>
                        <p className="text-sm font-semibold">Rounds</p>
                        <ul className="mt-1 space-y-2 text-sm text-muted-foreground">
                          {parseContestRounds(post.rounds).map((round, index) => (
                            <li key={`${index}-${round.heading}`}>
                              {round.heading ? (
                                <p className="flex gap-2">
                                  <span aria-hidden="true">🔹</span>
                                  <span className="font-medium text-foreground">{round.heading}</span>
                                </p>
                              ) : null}
                              {round.details.length > 0 && (
                                <p className="ml-6 whitespace-pre-line">{round.details.join('\n')}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {post.prizes && (
                      <div>
                        <p className="flex items-center gap-2 text-sm font-semibold"><Trophy className="size-4" aria-hidden="true" />Prizes</p>
                        <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
                          {post.prizes.split(/\r?\n/).filter((prize) => prize.trim()).map((prize, index) => (
                            <li key={`${index}-${prize}`} className="flex gap-2">
                              <span aria-hidden="true">{prizeMedals[index] ?? '🏆'}</span><span>{prize.trim()}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {post.registrationUrl && !isEventExpired(post.eventDate) && (
                      <a
                        className="inline-flex h-9 w-fit items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                        href={post.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Register now <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
                    )}
                    {post.registrationUrl && isEventExpired(post.eventDate) && (
                      <p className="text-sm text-muted-foreground">Registration closed</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Posted {new Date(post.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </p>
                    <div className="flex flex-wrap gap-1.5" aria-label="Participating branches">
                      {post.branchCodes.map((code) => (
                        <span key={code} className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">{code}</span>
                      ))}
                    </div>
                    {post.otherCollegesCanParticipate && (
                      <p className="flex items-center gap-2 text-sm text-primary">
                        <Globe2 className="size-4" aria-hidden="true" /> Other colleges can participate
                      </p>
                    )}
                    {post.isCreator && post.eventDate && new Date(`${post.eventDate}T00:00:00`).getTime() <= Date.now() && (
                      <Button type="button" variant="outline" size="sm" onClick={() => setAttendancePost(post)}>
                        <ClipboardCheck aria-hidden="true" /> Record participation
                      </Button>
                    )}
                    {!post.isCreator && (
                      <div className="flex justify-end border-t pt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={post.isReported || reportSubmitting}
                          onClick={() => {
                            setReportReason(activityReportReasons[0])
                            setReportDetails('')
                            setReportPost(post)
                          }}
                        >
                          <Flag aria-hidden="true" />
                          {post.isReported ? 'Reported' : 'Report'}
                        </Button>
                      </div>
                    )}
                  </article>
                  </Panel>
                </Fragment>
                )
              })}
            </div>
            ) : (
              <Panel>
                <div className="rounded-lg border border-dashed p-8 text-center">
                  <p className="font-medium">
                    {search.trim() ? 'No contests match your search' : 'No contests posted yet'}
                  </p>
                  {!search.trim() && <p className="mt-1 text-sm text-muted-foreground">Be the first to share one with your college.</p>}
                </div>
              </Panel>
            )}
          </section>
        ) : (
          <StudentActivities
            category={activeTab}
            search={search}
            navigate={navigate}
            onOpenAttendance={setActivityAttendancePost}
          />
        )}
      </div>

      <Modal
        open={reportPost !== null}
        onClose={() => {
          if (reportSubmitting) return
          setReportPost(null)
          setReportDetails('')
        }}
        title="Report contest or event"
        description="Reports are reviewed by an administrator. The post stays visible unless it is removed."
        footer={
          <>
            <Button variant="outline" disabled={reportSubmitting} onClick={() => setReportPost(null)}>Cancel</Button>
            <Button
              disabled={reportSubmitting || (reportReason === 'Other' && reportDetails.trim().length < 5)}
              onClick={() => { void submitReport() }}
            >
              {reportSubmitting ? 'Submitting…' : 'Submit report'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Reason
            <select
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value as ActivityReportReason)}
            >
              {activityReportReasons.map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Details {reportReason === 'Other' ? '(required)' : '(optional)'}
            <Textarea
              value={reportDetails}
              maxLength={1000}
              onChange={(event) => setReportDetails(event.target.value)}
              placeholder="Add context to help the administrator review this report."
            />
          </label>
        </div>
      </Modal>
    </>
  )
}
