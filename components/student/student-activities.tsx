'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Check,
  Dumbbell,
  ExternalLink,
  Mail,
  MapPin,
  Music2,
  Phone,
  Pencil,
  Plus,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'

import { Modal, Panel } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { View } from '@/components/app-shell'
import { useStudentAccount } from '@/components/student/student-account-provider'
import {
  DEFAULT_STUDENT_ACTIVITIES,
  MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES,
  type StudentActivityCategory,
  type StudentActivityPostType,
} from '@/lib/student-activities'
import { normalizeRegistrationUrl } from '@/lib/student-event-posts'

type InterestedStudent = {
  name: string
  email: string
}

type StudentActivityPost = {
  id: string
  category: StudentActivityCategory
  activityName: string
  title: string
  postType: StudentActivityPostType
  description: string
  startsAt: string
  venue: string
  registrationUrl: string | null
  organizerName: string
  contactPhone: string | null
  contactEmail: string | null
  shareContactPhone: boolean
  shareContactEmail: boolean
  posterUrl: string | null
  createdAt: string
  interestedCount: number
  isInterested: boolean
  isCreator: boolean
  interestedStudents?: InterestedStudent[]
}

type ActivityForm = {
  category: StudentActivityCategory
  activityName: string
  title: string
  postType: StudentActivityPostType
  description: string
  startsAt: string
  venue: string
  registrationUrl: string
  shareContactPhone: boolean
  shareContactEmail: boolean
}

const EMPTY_FORM: ActivityForm = {
  category: 'sports',
  activityName: '',
  title: '',
  postType: 'scheduled',
  description: '',
  startsAt: '',
  venue: '',
  registrationUrl: '',
  shareContactPhone: false,
  shareContactEmail: false,
}

const DEFAULT_ACTIVITY_IMAGES: Record<string, string> = {
  'sports:cricket': '/cricket-default.webp',
  'sports:kabaddi': '/kabaddi-default.webp',
  'sports:volleyball': '/volleyball-default.webp',
  'cultural:singing': '/singing-default.webp',
  'cultural:dancing': '/dancing-default.webp',
}

function localDateTimeValue(value: string) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function formatActivityDate(value: string) {
  return new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function StudentActivities({
  category,
  search,
  navigate,
}: {
  category: StudentActivityCategory
  search: string
  navigate: (view: View) => void
}) {
  const { account, loading: accountLoading } = useStudentAccount()
  const [posts, setPosts] = useState<StudentActivityPost[]>([])
  const [loading, setLoading] = useState(true)
  const [postOpen, setPostOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<ActivityForm>(EMPTY_FORM)
  const [poster, setPoster] = useState<File | null>(null)
  const [existingPosterUrl, setExistingPosterUrl] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [busyPostId, setBusyPostId] = useState<string | null>(null)

  async function loadPosts() {
    const response = await fetch('/api/student/activities', { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? 'Unable to load activities.')
    setPosts((result as { posts: StudentActivityPost[] }).posts)
  }

  useEffect(() => {
    let active = true
    void fetch('/api/student/activities', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Unable to load activities.')
        return result as { posts: StudentActivityPost[] }
      })
      .then((result) => {
        if (active) setPosts(result.posts)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to load activities.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const visiblePosts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return posts.filter((post) => {
      const matchesCategory = post.category === category
      const matchesQuery = !query || [post.activityName, post.title, post.description, post.venue]
        .some((value) => value.toLocaleLowerCase().includes(query))
      return matchesCategory && matchesQuery
    })
  }, [posts, search, category])

  function resetForm(selectedCategory = category) {
    setForm({ ...EMPTY_FORM, category: selectedCategory })
    setPoster(null)
    setExistingPosterUrl(null)
    setEditingId(null)
  }

  function openNewPost() {
    resetForm(category)
    setPostOpen(true)
  }

  function openEdit(post: StudentActivityPost) {
    setEditingId(post.id)
    setForm({
      category: post.category,
      activityName: post.activityName,
      title: post.title,
      postType: post.postType,
      description: post.description,
      startsAt: localDateTimeValue(post.startsAt),
      venue: post.venue,
      registrationUrl: post.registrationUrl ?? '',
      shareContactPhone: post.shareContactPhone,
      shareContactEmail: post.shareContactEmail,
    })
    setExistingPosterUrl(post.posterUrl)
    setPoster(null)
    setPostOpen(true)
  }

  function choosePoster(file: File | undefined) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Choose a PNG, JPEG, or WebP poster image.')
      return
    }
    if (file.size > MAX_STUDENT_ACTIVITY_POSTER_SIZE_BYTES) {
      toast.error('The poster must be 5 MB or smaller.')
      return
    }
    setPoster(file)
  }

  async function submitPost() {
    if (!form.activityName.trim() || !form.title.trim() || !form.description.trim() || !form.startsAt || !form.venue.trim()) {
      toast.error('Complete the activity, title, description, date, and venue.')
      return
    }
    const registrationUrl = normalizeRegistrationUrl(form.registrationUrl)
    if (form.registrationUrl.trim() && !registrationUrl) {
      toast.error('Enter a valid HTTP or HTTPS registration link.')
      return
    }

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.set('post', JSON.stringify({
        ...form,
        registrationUrl,
        startsAt: new Date(form.startsAt).toISOString(),
      }))
      if (poster) formData.set('poster', poster)
      const response = await fetch(
        editingId ? `/api/student/activities/${editingId}` : '/api/student/activities',
        { method: editingId ? 'PUT' : 'POST', body: formData },
      )
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to save this activity.')

      setPostOpen(false)
      resetForm()
      toast.success(editingId ? 'Activity updated.' : 'Activity posted.')
      if (result.notificationError) {
        toast.warning('The activity was saved, but matching students could not be notified.')
      }
      try {
        await loadPosts()
      } catch (error) {
        toast.error(error instanceof Error ? `Saved, but could not refresh the list: ${error.message}` : 'Saved, but could not refresh the list.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save this activity.')
    } finally {
      setSubmitting(false)
    }
  }

  async function toggleInterest(post: StudentActivityPost) {
    setBusyPostId(post.id)
    try {
      const response = await fetch(`/api/student/activities/${post.id}/interest`, {
        method: post.isInterested ? 'DELETE' : 'POST',
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to update your interest.')
      const isInterested = !post.isInterested
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, isInterested, interestedCount: item.interestedCount + (isInterested ? 1 : -1) }
        : item))
      try {
        await loadPosts()
      } catch (error) {
        toast.error(error instanceof Error ? `Interest updated, but could not refresh the list: ${error.message}` : 'Interest updated, but could not refresh the list.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update your interest.')
    } finally {
      setBusyPostId(null)
    }
  }

  async function deletePost(post: StudentActivityPost) {
    if (!window.confirm(`Delete your ${post.activityName} post? This also removes its interest responses.`)) return
    setBusyPostId(post.id)
    try {
      const response = await fetch(`/api/student/activities/${post.id}`, { method: 'DELETE' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to delete this activity.')
      setPosts((current) => current.filter((item) => item.id !== post.id))
      toast.success('Activity deleted.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete this activity.')
    } finally {
      setBusyPostId(null)
    }
  }

  return (
    <section className="mb-8 space-y-4" aria-labelledby="student-activities-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="student-activities-heading" className="text-xl font-semibold capitalize">{category} activities</h2>
          <p className="mt-1 text-sm text-muted-foreground">Find people to play, practice, and create with.</p>
        </div>
        <Button onClick={openNewPost}>
          <Plus aria-hidden="true" /> Post activity
        </Button>
      </div>

      {!accountLoading
        && account
        && !account.activityInterests.categories.length
        && !account.activityInterests.activityNames.length && (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Set activity interests in your profile to receive notifications for matching posts. You can still browse all activities.</p>
            <Button variant="outline" onClick={() => navigate({ name: 'onboarding' })}>Set interests</Button>
          </div>
        </Panel>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-muted-foreground" role="status">Loading activities…</p>
      ) : visiblePosts.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visiblePosts.map((post) => {
            const ActivityIcon = post.category === 'sports' ? Dumbbell : Music2
            const defaultPosterUrl = DEFAULT_ACTIVITY_IMAGES[
              `${post.category}:${post.activityName.trim().toLocaleLowerCase()}`
            ]
            return (
              <Panel key={post.id} className="overflow-hidden p-0">
                {post.posterUrl ? (
                  <img
                    src={post.posterUrl}
                    alt={`${post.title} activity poster`}
                    className="block h-48 w-full bg-muted object-cover"
                  />
                ) : defaultPosterUrl ? (
                  <img
                    src={defaultPosterUrl}
                    alt={`${post.activityName} match`}
                    className="block h-48 w-full bg-muted object-cover"
                  />
                ) : (
                  <div
                    role="img"
                    aria-label={`${post.activityName} default activity poster`}
                    className={`flex h-40 items-center justify-center ${post.category === 'sports' ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200' : 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/40 dark:text-fuchsia-200'}`}
                  >
                    <div className="flex flex-col items-center gap-2">
                      <ActivityIcon className="size-12" aria-hidden="true" />
                      <span className="text-sm font-semibold">{post.activityName}</span>
                    </div>
                  </div>
                )}
                <article className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium capitalize text-secondary-foreground">{post.category}</span>
                    <span className="rounded-full border px-2.5 py-1 text-xs font-medium">{post.postType === 'scheduled' ? 'Scheduled event' : 'Casual meetup'}</span>
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold">{post.title}</h3>
                    <p className="text-sm text-muted-foreground">{post.activityName}</p>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap text-sm">{post.description}</p>
                  <div className="space-y-2 text-sm text-muted-foreground">
                    <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{formatActivityDate(post.startsAt)}</p>
                    <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{post.venue}</p>
                    {post.registrationUrl && (
                      <a
                        className="flex w-fit items-center gap-2 text-primary hover:underline"
                        href={post.registrationUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink className="size-4" aria-hidden="true" /> Registration link
                      </a>
                    )}
                    <p>Posted by {post.organizerName}</p>
                    {post.contactEmail && (
                      <a className="flex w-fit items-center gap-2 text-primary hover:underline" href={`mailto:${post.contactEmail}`}>
                        <Mail className="size-4" aria-hidden="true" /> Email organizer
                      </a>
                    )}
                    {post.contactPhone && (
                      <a className="flex w-fit items-center gap-2 text-primary hover:underline" href={`tel:${post.contactPhone}`}>
                        <Phone className="size-4" aria-hidden="true" /> Call organizer
                      </a>
                    )}
                    {post.isInterested && !post.contactEmail && !post.contactPhone && (
                      <p className="text-xs">The organizer has not shared contact details.</p>
                    )}
                  </div>
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Users className="size-4" aria-hidden="true" />
                    {post.interestedCount} interested
                  </p>
                  {post.isCreator && post.interestedStudents && (
                    <details className="rounded-lg border px-3 py-2 text-sm">
                      <summary className="cursor-pointer font-medium">View interested students</summary>
                      {post.interestedStudents.length ? (
                        <ul className="mt-2 space-y-2">
                          {post.interestedStudents.map((student) => (
                            <li key={student.email}>
                              <p>{student.name}</p>
                              <a className="text-primary hover:underline" href={`mailto:${student.email}`}>{student.email}</a>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="mt-2 text-muted-foreground">No one has expressed interest yet.</p>}
                    </details>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {post.isCreator ? (
                      <>
                        <Button variant="outline" size="sm" onClick={() => openEdit(post)}>
                          <Pencil aria-hidden="true" /> Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyPostId === post.id}
                          onClick={() => { void deletePost(post) }}
                        >
                          <Trash2 aria-hidden="true" /> Delete
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant={post.isInterested ? 'outline' : 'default'}
                        size="sm"
                        disabled={busyPostId === post.id}
                        onClick={() => { void toggleInterest(post) }}
                      >
                        {post.isInterested ? <Check aria-hidden="true" /> : <Users aria-hidden="true" />}
                        {post.isInterested ? 'Interested' : "I'm interested"}
                      </Button>
                    )}
                  </div>
                </article>
              </Panel>
            )
          })}
        </div>
      ) : (
        <Panel>
          <div className="rounded-lg border border-dashed p-8 text-center">
            <p className="font-medium">
              {search.trim() ? 'No activities match your search' : 'No activities posted yet'}
            </p>
            {!search.trim() && <p className="mt-1 text-sm text-muted-foreground">Share an activity and find others who are interested.</p>}
          </div>
        </Panel>
      )}

      <Modal
        open={postOpen}
        onClose={() => {
          if (submitting) return
          setPostOpen(false)
          resetForm()
        }}
        title={editingId ? 'Edit activity' : 'Post an activity'}
        description="Choose a category and activity. A new activity name is saved only with this post."
        footer={
          <>
            <Button variant="outline" disabled={submitting} onClick={() => { setPostOpen(false); resetForm() }}>Cancel</Button>
            <Button disabled={submitting} onClick={() => { void submitPost() }}>
              {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Post activity'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium capitalize">Category: {form.category}</p>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Sport or cultural activity
            <Input
              list={`student-activity-options-${form.category}`}
              value={form.activityName}
              maxLength={80}
              onChange={(event) => setForm((current) => ({ ...current, activityName: event.target.value }))}
              placeholder={form.category === 'sports' ? 'e.g. Cricket or add a new sport' : 'e.g. Singing or add a new activity'}
              required
            />
            <datalist id={`student-activity-options-${form.category}`}>
              {DEFAULT_STUDENT_ACTIVITIES[form.category].map((activity) => <option key={activity} value={activity} />)}
            </datalist>
            <span className="text-xs font-normal text-muted-foreground">Start typing to choose a suggestion or enter a new activity name.</span>
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Post type
            <select
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              value={form.postType}
              onChange={(event) => setForm((current) => ({ ...current, postType: event.target.value as StudentActivityPostType }))}
            >
              <option value="scheduled">Scheduled event</option>
              <option value="casual">Casual meetup</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Title
            <Input
              value={form.title}
              maxLength={180}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="e.g. Evening volleyball at the college court"
              required
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Description
            <textarea
              className="min-h-24 rounded-lg border border-input bg-background px-3 py-2 text-sm"
              value={form.description}
              maxLength={2000}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              placeholder="Share the details and who is welcome."
              required
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Date and time
              <Input
                type="datetime-local"
                value={form.startsAt}
                onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))}
                required
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Venue
              <Input
                value={form.venue}
                maxLength={250}
                onChange={(event) => setForm((current) => ({ ...current, venue: event.target.value }))}
                placeholder="e.g. College sports ground"
                required
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Registration link (optional)
            <Input
              type="url"
              value={form.registrationUrl}
              maxLength={2048}
              onChange={(event) => setForm((current) => ({ ...current, registrationUrl: event.target.value }))}
              placeholder="https://example.com/register"
            />
            <span className="text-xs font-normal text-muted-foreground">Add an HTTP or HTTPS link if students need to register.</span>
          </label>

          <fieldset className="flex flex-col gap-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Contact details for interested students</legend>
            <p className="text-xs text-muted-foreground">Only students who click “I’m interested” can see the details you choose to share.</p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.shareContactEmail}
                disabled={!account?.email && !form.shareContactEmail}
                onChange={(event) => setForm((current) => ({ ...current, shareContactEmail: event.target.checked }))}
              />
              <span>Email{account?.email ? ` (${account.email})` : ' (not available on your account)'}</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.shareContactPhone}
                disabled={!account?.phone.trim() && !form.shareContactPhone}
                onChange={(event) => setForm((current) => ({ ...current, shareContactPhone: event.target.checked }))}
              />
              <span>Phone{account?.phone.trim() ? ` (${account.phone})` : ' (add a phone number to your profile first)'}</span>
            </label>
          </fieldset>

          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 px-4 py-5 text-center hover:border-primary/50">
            <UploadCloud className="size-6 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">{poster?.name ?? (existingPosterUrl ? 'Current poster kept unless replaced' : 'Add a poster (optional)')}</span>
            <span className="text-xs text-muted-foreground">PNG, JPEG, or WebP · up to 5 MB · resized to 503 x 318 and compressed</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => choosePoster(event.target.files?.[0])}
            />
          </label>
          {!poster && !existingPosterUrl && (
            <p className="text-xs text-muted-foreground">Without a poster, the activity card uses an illustration for Sports or Cultural.</p>
          )}
        </div>
      </Modal>
    </section>
  )
}
