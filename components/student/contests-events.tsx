'use client'

import { useEffect, useMemo, useState } from 'react'
import { Dumbbell, ExternalLink, Globe2, Music2, Plus, Search, Trophy, UploadCloud } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal, PageHeader, Panel } from '@/components/shared'
import { BranchMultiSelect } from '@/components/shared/branch-multi-select'
import { StudentActivities } from '@/components/student/student-activities'
import type { View } from '@/components/app-shell'
import type { StudentContestsEventsTab } from '@/lib/student-activities'
import type { StudentEventPostKind } from '@/lib/student-event-posts'

type StudentEventPost = {
  id: string
  type: StudentEventPostKind
  title: string
  registrationUrl: string | null
  posterUrl: string | null
  branchCodes: string[]
  otherCollegesCanParticipate: boolean
  createdAt: string
}

type StudentEventFeedResponse = {
  posts: StudentEventPost[]
  canPost: boolean
}

const MAX_POSTER_SIZE = 5 * 1024 * 1024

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
  const [postOpen, setPostOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [registrationUrl, setRegistrationUrl] = useState('')
  const [selectedBranches, setSelectedBranches] = useState<string[]>([])
  const [otherCollegesCanParticipate, setOtherCollegesCanParticipate] = useState(false)
  const [poster, setPoster] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)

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
    return posts.filter((post) => !query || post.title.toLocaleLowerCase().includes(query))
  }, [posts, search])

  function resetForm() {
    setTitle('')
    setRegistrationUrl('')
    setSelectedBranches([])
    setOtherCollegesCanParticipate(false)
    setPoster(null)
  }

  function choosePoster(file: File | undefined) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Choose a PNG, JPEG, or WebP poster image.')
      return
    }
    if (file.size > MAX_POSTER_SIZE) {
      toast.error('The poster must be 5 MB or smaller.')
      return
    }
    setPoster(file)
  }

  async function submitPost() {
    if (!title.trim()) {
      toast.error('Enter a title for the poster.')
      return
    }
    if (selectedBranches.length === 0) {
      toast.error('Select at least one participating branch.')
      return
    }
    if (!poster) {
      toast.error('Upload the poster image.')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.set('post', JSON.stringify({
        type: 'contest',
        title: title.trim(),
        registrationUrl: registrationUrl.trim() || null,
        branchCodes: selectedBranches,
        otherCollegesCanParticipate,
      }))
      formData.set('poster', poster)
      const response = await fetch('/api/student/events', { method: 'POST', body: formData })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to post this item.')
      setPostOpen(false)
      resetForm()
      toast.success('Contest posted successfully.')
      if (!result.registrationUrl) {
        toast.warning('No registration link was detected, so this post has no Register Now button.')
      }
      try {
        await loadPosts()
      } catch (error) {
        toast.error(error instanceof Error ? `Posted, but could not refresh the list: ${error.message}` : 'Posted, but could not refresh the list.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to post this item.')
    } finally {
      setSubmitting(false)
    }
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
              {canPost && <Button onClick={() => setPostOpen(true)}><Plus aria-hidden="true" /> Post contest</Button>}
            </div>
            {loading ? (
              <p className="py-8 text-center text-sm text-muted-foreground" role="status">Loading contests…</p>
            ) : visiblePosts.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visiblePosts.map((post) => (
                <Panel key={post.id} className="overflow-hidden p-0">
                  {post.posterUrl && (
                    <div className="flex w-full items-center justify-center bg-muted p-2">
                      <img
                        src={post.posterUrl}
                        alt={`${post.title} poster`}
                        className="block h-auto max-h-[75vh] w-auto max-w-full object-contain"
                      />
                    </div>
                  )}
                  <article className="flex flex-col gap-3 p-4">
                    <h2 className="text-lg font-semibold">{post.title}</h2>
                    {post.registrationUrl && (
                      <a
                        className="inline-flex h-9 w-fit items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                        href={post.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Register now <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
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
                  </article>
                </Panel>
              ))}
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
          <StudentActivities category={activeTab} search={search} navigate={navigate} />
        )}
      </div>

      <Modal
        open={postOpen}
        onClose={() => {
          if (submitting) return
          setPostOpen(false)
          resetForm()
        }}
        title="Post a contest"
        description="Add a title and poster, then choose which branches can participate."
        footer={
          <>
            <Button variant="outline" disabled={submitting} onClick={() => { setPostOpen(false); resetForm() }}>Cancel</Button>
            <Button disabled={submitting} onClick={() => { void submitPost() }}>
              {submitting ? 'Posting…' : 'Post contest'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Title
            <Input value={title} maxLength={180} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Data Dazzle 2026" />
          </label>

          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 px-4 py-6 text-center hover:border-primary/50">
            <UploadCloud className="size-7 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">{poster?.name ?? 'Upload contest poster'}</span>
            <span className="text-xs text-muted-foreground">PNG, JPEG, or WebP · up to 5 MB</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => choosePoster(event.target.files?.[0])}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Registration URL (optional)
            <Input
              type="url"
              maxLength={2048}
              value={registrationUrl}
              onChange={(event) => setRegistrationUrl(event.target.value)}
              placeholder="https://..."
            />
            <span className="text-xs font-normal text-muted-foreground">
              We’ll use a valid web link scanned from the poster QR code. This URL is a fallback if the QR has no registration link.
            </span>
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Participating branches</legend>
            <p className="text-xs text-muted-foreground">Students in these branches will receive an in-app notification.</p>
            <BranchMultiSelect
              value={selectedBranches}
              onChange={setSelectedBranches}
              disabled={submitting}
            />
            {selectedBranches.length === 0 && <p className="text-xs text-destructive" role="alert">Select at least one branch.</p>}
          </fieldset>

          <label className="flex items-start gap-3 rounded-lg border p-3">
            <input
              type="checkbox"
              checked={otherCollegesCanParticipate}
              onChange={(event) => setOtherCollegesCanParticipate(event.target.checked)}
              className="mt-1 accent-primary"
            />
            <span>
              <span className="block text-sm font-medium">Other colleges can participate</span>
              <span className="block text-xs text-muted-foreground">Mark this if students outside our college are eligible.</span>
            </span>
          </label>
        </div>
      </Modal>
    </>
  )
}
