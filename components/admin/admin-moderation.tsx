'use client'

import { useEffect, useState } from 'react'
import { CalendarDays, ExternalLink, Flag, ImageOff, MapPin, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { Panel } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/faculty/bits'
import { FilterSelect, ReasonModal, Tabs } from '@/components/admin/admin-bits'
import type { ModerationDecision, ModerationPost, ModerationReport } from '@/lib/student-activity-moderation'
import { DEFAULT_STUDENT_ACTIVITY_IMAGES } from '@/lib/student-activities'

type StatusFilter = 'Pending' | 'Resolved' | 'All'
type ModerationView = 'Reports' | 'All posts'
const VIEWS: ModerationView[] = ['Reports', 'All posts']

const decisionLabels: Record<ModerationDecision, string> = {
  Dismissed: 'Dismiss report',
  Removed: 'Remove post',
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

type PostContext = Pick<
  ModerationPost,
  'contentType' | 'registrationUrl' | 'postType' | 'startsAt' | 'venue' | 'branchCodes' | 'otherCollegesCanParticipate'
>

function PostPoster({
  title,
  posterUrl,
  activityName,
  category,
}: Pick<ModerationPost, 'title' | 'posterUrl' | 'activityName' | 'category'>) {
  const defaultActivityPoster = category && activityName
    ? DEFAULT_STUDENT_ACTIVITY_IMAGES[`${category}:${activityName.trim().toLocaleLowerCase()}`]
    : null
  const imageUrl = posterUrl ?? defaultActivityPoster

  return (
    <div className="flex h-40 items-center justify-center bg-muted/50">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={`${title}${posterUrl ? ' poster' : ' activity image'}`}
          loading="lazy"
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-muted-foreground" role="img" aria-label={`${title}: no poster uploaded`}>
          <ImageOff className="size-8" aria-hidden="true" />
          <span className="text-xs">No poster uploaded</span>
        </div>
      )}
    </div>
  )
}

function PostDetails({ post }: { post: PostContext }) {
  return (
    <div className="space-y-1.5 text-sm text-muted-foreground">
      {post.postType && (
        <p>Activity type: {post.postType === 'scheduled' ? 'Scheduled event' : 'Casual meetup'}</p>
      )}
      {post.startsAt && (
        <p className="flex items-start gap-2">
          <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Starts {formatDate(post.startsAt)}
        </p>
      )}
      {post.venue && (
        <p className="flex items-start gap-2">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {post.venue}
        </p>
      )}
      {post.contentType === 'event' && (
        <>
          <p>Eligible branches: {post.branchCodes.length ? post.branchCodes.join(', ') : 'None listed'}</p>
          <p>Other colleges can participate: {post.otherCollegesCanParticipate ? 'Yes' : 'No'}</p>
        </>
      )}
      {post.registrationUrl && (
        <a className="flex w-fit items-center gap-1 text-primary hover:underline" href={post.registrationUrl} target="_blank" rel="noreferrer">
          <ExternalLink className="size-4" aria-hidden="true" />
          Registration link
        </a>
      )}
    </div>
  )
}

export function Moderation() {
  const [view, setView] = useState<ModerationView>('Reports')
  const [status, setStatus] = useState<StatusFilter>('Pending')
  const [reports, setReports] = useState<ModerationReport[]>([])
  const [posts, setPosts] = useState<ModerationPost[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [review, setReview] = useState<{ report: ModerationReport; decision: ModerationDecision } | null>(null)
  const [postToRemove, setPostToRemove] = useState<ModerationPost | null>(null)
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    const query = view === 'Reports' ? `view=reports&status=${status}` : 'view=posts'
    void fetch(`/api/admin/moderation?${query}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Could not load moderation reports.')
        return result as { reports?: ModerationReport[]; posts?: ModerationPost[] }
      })
      .then((result) => {
        if (!active) return
        if (view === 'Reports') setReports(result.reports ?? [])
        else setPosts(result.posts ?? [])
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Could not load moderation data.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [view, status, reloadKey])

  async function decide(note: string) {
    if (!review) return
    setSaving(true)
    try {
      const response = await fetch(`/api/admin/moderation/${review.report.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: review.decision, note }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not save this moderation decision.')
      toast.success(review.decision === 'Removed' ? 'Post removed from student view.' : 'Report dismissed.')
      setReview(null)
      setReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save this moderation decision.')
    } finally {
      setSaving(false)
    }
  }

  async function removePost(note: string) {
    if (!postToRemove) return
    setSaving(true)
    try {
      const response = await fetch(`/api/admin/moderation/posts/${postToRemove.contentType}/${postToRemove.postId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not remove this post.')
      toast.success('Post hidden from students.')
      setPostToRemove(null)
      setReloadKey((key) => key + 1)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not remove this post.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Tabs tabs={VIEWS} value={view} onChange={setView} label="Moderation views" />
      {view === 'Reports' && (
        <div className="flex justify-end">
          <FilterSelect
            label="Report status"
            value={status}
            onChange={(value) => setStatus(value as StatusFilter)}
            options={['Pending', 'Resolved', 'All']}
          />
        </div>
      )}
      {loadError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{loadError}</p>}
      {loading ? (
        <p className="py-6 text-center text-sm text-muted-foreground" role="status">Loading moderation data…</p>
      ) : view === 'Reports' && reports.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {reports.map((report) => (
            <Panel key={report.id} className="overflow-hidden p-0">
              <PostPoster
                title={report.title}
                posterUrl={report.posterUrl}
                activityName={report.activityName}
                category={report.category}
              />
              <div className="space-y-4 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold break-words">{report.title}</h2>
                      <Pill>{report.status}</Pill>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {report.subtitle} · {report.contentType === 'activity' ? 'Activity' : 'Contest/event'} · Posted by {report.author}
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground">Reported {formatDate(report.reportedAt)}</span>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <Flag className="size-4 text-warning" aria-hidden="true" />
                    {report.reason}
                    <span className="font-normal text-muted-foreground">· Reported by {report.reporter}</span>
                  </p>
                  {report.details && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{report.details}</p>}
                </div>

                <PostDetails post={report} />
                {report.description && (
                  <div className="rounded-lg border p-3">
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Post description</p>
                    <p className="whitespace-pre-wrap break-words text-sm">{report.description}</p>
                  </div>
                )}

                {report.status === 'Resolved' ? (
                  <p className="flex items-start gap-2 border-t pt-3 text-sm text-muted-foreground">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {report.decision === 'Removed' ? 'Post removed' : 'Report dismissed'}
                    {report.note ? ` · ${report.note}` : ''}
                    {report.reviewedAt ? ` · ${formatDate(report.reviewedAt)}` : ''}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    <Button variant="outline" disabled={saving} onClick={() => setReview({ report, decision: 'Dismissed' })}>
                      Dismiss report
                    </Button>
                    <Button variant="destructive" disabled={saving} onClick={() => setReview({ report, decision: 'Removed' })}>
                      Remove post
                    </Button>
                  </div>
                )}
              </div>
            </Panel>
          ))}
        </div>
      ) : view === 'All posts' && posts.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {posts.map((post) => (
            <Panel key={post.id} className="overflow-hidden p-0">
              <PostPoster
                title={post.title}
                posterUrl={post.posterUrl}
                activityName={post.activityName}
                category={post.category}
              />
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold break-words">{post.title}</h2>
                      <Pill tone={post.hidden ? 'warning' : 'success'}>{post.hidden ? 'Removed' : 'Visible to students'}</Pill>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {post.subtitle} · {post.contentType === 'activity' ? 'Activity' : 'Contest/event'} · Posted by {post.author}
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground">{formatDate(post.createdAt)}</span>
                </div>
                <PostDetails post={post} />
                {post.description && (
                  <div className="rounded-lg border p-3">
                    <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Post description</p>
                    <p className="whitespace-pre-wrap break-words text-sm">{post.description}</p>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 border-t pt-3">
                  <p className="text-xs text-muted-foreground">{post.reportCount} report{post.reportCount === 1 ? '' : 's'}</p>
                  {!post.hidden && (
                    <Button variant="destructive" size="sm" disabled={saving} onClick={() => setPostToRemove(post)}>
                      Remove post
                    </Button>
                  )}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <div className="rounded-lg border border-dashed p-8 text-center">
            <p className="font-medium">
              {view === 'All posts' ? 'No student posts found' : status === 'Pending' ? 'No reports to review' : 'No moderation history'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {view === 'All posts'
                ? 'Student contests, events, sports, and cultural activities will appear here.'
                : status === 'Pending' ? 'Student reports will appear here for review.' : 'Reviewed student reports will appear here.'}
            </p>
          </div>
        </Panel>
      )}

      <ReasonModal
        open={review !== null}
        onClose={() => { if (!saving) setReview(null) }}
        title={review ? decisionLabels[review.decision] : 'Review report'}
        description={review?.decision === 'Removed'
          ? 'The post will be hidden from students. Add a note explaining this decision.'
          : 'This report will be marked resolved and the post will remain visible.'}
        label="Review note"
        confirmLabel={review ? decisionLabels[review.decision] : 'Confirm'}
        destructive={review?.decision === 'Removed'}
        onConfirm={(note) => { void decide(note) }}
      />
      <ReasonModal
        open={postToRemove !== null}
        onClose={() => { if (!saving) setPostToRemove(null) }}
        title="Remove student post"
        description="This hides the post from students and resolves any pending reports. Add a note explaining the action."
        label="Removal note"
        confirmLabel="Remove post"
        destructive
        onConfirm={(note) => { void removePost(note) }}
      />
      {saving && <span className="sr-only" role="status">Saving moderation decision…</span>}
    </>
  )
}
