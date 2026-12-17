'use client'

import { useRef, useState } from 'react'
import { ArrowLeft, UploadCloud } from 'lucide-react'
import { toast } from 'sonner'

import type { View } from '@/components/app-shell'
import { BranchMultiSelect } from '@/components/shared/branch-multi-select'
import { PageHeader, Panel } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { localDateInputValue } from '@/lib/local-date-input'

const MAX_POSTER_SIZE = 5 * 1024 * 1024

export function PostContest({ navigate }: { navigate: (view: View) => void }) {
  const [title, setTitle] = useState('')
  const [organizerName, setOrganizerName] = useState('')
  const [round1Title, setRound1Title] = useState('')
  const [round1Details, setRound1Details] = useState('')
  const [round2Title, setRound2Title] = useState('')
  const [round2Details, setRound2Details] = useState('')
  const [firstPrize, setFirstPrize] = useState('')
  const [secondPrize, setSecondPrize] = useState('')
  const [thirdPrize, setThirdPrize] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [venue, setVenue] = useState('')
  const [teamSize, setTeamSize] = useState('')
  const [registrationUrl, setRegistrationUrl] = useState('')
  const [selectedBranches, setSelectedBranches] = useState<string[]>([])
  const [otherCollegesCanParticipate, setOtherCollegesCanParticipate] = useState(false)
  const [poster, setPoster] = useState<File | null>(null)
  const [dateConfirmed, setDateConfirmed] = useState(false)
  const [datePreviewLoading, setDatePreviewLoading] = useState(false)
  const [datePreviewWarning, setDatePreviewWarning] = useState('')
  const datePreviewSequence = useRef(0)
  const [submitting, setSubmitting] = useState(false)

  async function choosePoster(file: File | undefined) {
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
    setEventDate('')
    setDateConfirmed(false)
    setDatePreviewWarning('')
    const sequence = ++datePreviewSequence.current
    setDatePreviewLoading(true)
    try {
      const formData = new FormData()
      formData.set('poster', file)
      const response = await fetch('/api/student/events/date-preview', { method: 'POST', body: formData })
      const result = await response.json() as { eventDate?: string | null; warning?: string; error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Unable to read the date from this poster.')
      if (sequence !== datePreviewSequence.current) return
      if (result.eventDate) {
        setEventDate(result.eventDate)
        setDatePreviewWarning('Date detected from poster. Check it against the poster and confirm below.')
      } else {
        setDatePreviewWarning(result.warning ?? 'Enter the event date shown on the poster.')
      }
    } catch (error: unknown) {
      if (sequence === datePreviewSequence.current) {
        setDatePreviewWarning(error instanceof Error ? error.message : 'Enter the event date shown on the poster.')
      }
    } finally {
      if (sequence === datePreviewSequence.current) setDatePreviewLoading(false)
    }
  }

  async function submitPost() {
    if (!title.trim()) return toast.error('Enter the contest title.')
    if (!eventDate || !dateConfirmed) return toast.error('Enter and confirm the event date.')
    if (eventDate < localDateInputValue()) return toast.error('Choose today or a future event date.')
    if (!venue.trim()) return toast.error('Enter the venue.')
    if (!teamSize.trim()) return toast.error('Enter the team size.')
    if (selectedBranches.length === 0) return toast.error('Select at least one participating branch.')
    if (!poster) return toast.error('Upload the contest poster.')

    setSubmitting(true)
    try {
      const formData = new FormData()
      formData.set('post', JSON.stringify({
        type: 'contest',
        title: title.trim(),
        rounds: [
          { label: 'Round 1', title: round1Title.trim(), details: round1Details.trim() },
          { label: 'Round 2', title: round2Title.trim(), details: round2Details.trim() },
        ]
          .filter((round) => round.title || round.details)
          .map((round) => [round.title ? `${round.label} – ${round.title}` : round.label, round.details].filter(Boolean).join('\n'))
          .join('\n'),
        prizes: [
          firstPrize.trim() && `1st Prize – ${firstPrize.trim()}`,
          secondPrize.trim() && `2nd Prize – ${secondPrize.trim()}`,
          thirdPrize.trim() && `3rd Prize – ${thirdPrize.trim()}`,
        ].filter(Boolean).join('\n'),
        venue: venue.trim(),
        teamSize: teamSize.trim(),
        organizerName: organizerName.trim(),
        eventDate,
        registrationUrl: registrationUrl.trim() || null,
        branchCodes: selectedBranches,
        otherCollegesCanParticipate,
      }))
      formData.set('poster', poster)
      const response = await fetch('/api/student/events', { method: 'POST', body: formData })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to post this contest.')
      toast.success('Contest posted successfully.')
      if (result.notificationError) toast.warning('The contest was posted, but some students could not be notified.')
      navigate({ name: 'student-events', tab: 'contest' })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to post this contest.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title="Post a contest"
        description="Publish complete contest details with a poster."
        actions={
          <Button type="button" variant="outline" onClick={() => navigate({ name: 'student-events', tab: 'contest' })}>
            <ArrowLeft /> Back to contests
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <Panel title="Contest details">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
                Contest title *
                <Input value={title} maxLength={180} onChange={(event) => setTitle(event.target.value)} placeholder="CRACK ALGO 2026" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Organizer / club
                <Input value={organizerName} maxLength={180} onChange={(event) => setOrganizerName(event.target.value)} placeholder="NEXAA Club" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Team size *
                <Input value={teamSize} maxLength={100} onChange={(event) => setTeamSize(event.target.value)} placeholder="2 members" />
              </label>
              <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-medium sm:col-span-2">Rounds</legend>
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Round 1 title
                    <Input value={round1Title} maxLength={150} onChange={(event) => setRound1Title(event.target.value)} placeholder="e.g. Prelims" />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Round 1 details
                    <Textarea value={round1Details} maxLength={800} rows={2} onChange={(event) => setRound1Details(event.target.value)} placeholder="A quiz covering Aptitude, Reasoning, and Coding." />
                  </label>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Round 2 title
                    <Input value={round2Title} maxLength={150} onChange={(event) => setRound2Title(event.target.value)} placeholder="e.g. Mains" />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Round 2 details
                    <Textarea value={round2Details} maxLength={800} rows={2} onChange={(event) => setRound2Details(event.target.value)} placeholder="Solve DSA and Coding problems across Easy, Medium, and Hard difficulty levels." />
                  </label>
                </div>
              </fieldset>
              <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                <legend className="mb-2 text-sm font-medium sm:col-span-3">Prizes</legend>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  1st prize
                  <Input value={firstPrize} maxLength={330} onChange={(event) => setFirstPrize(event.target.value)} placeholder="e.g. ₹3,000" />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  2nd prize
                  <Input value={secondPrize} maxLength={330} onChange={(event) => setSecondPrize(event.target.value)} placeholder="e.g. ₹2,000" />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  3rd prize
                  <Input value={thirdPrize} maxLength={330} onChange={(event) => setThirdPrize(event.target.value)} placeholder="e.g. ₹1,000" />
                </label>
              </fieldset>
            </div>
          </Panel>

          <Panel title="Schedule and registration">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Event date *
                <Input type="date" required min={localDateInputValue()} value={eventDate} onChange={(event) => { setEventDate(event.target.value); setDateConfirmed(false) }} />
                <span className="text-xs font-normal text-muted-foreground">
                  {datePreviewLoading ? 'Reading the date from the poster…' : datePreviewWarning || 'The date is read from the poster when possible.'}
                </span>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Venue *
                <Input value={venue} maxLength={250} onChange={(event) => setVenue(event.target.value)} placeholder="HT Labs 1 & 2" />
              </label>
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={dateConfirmed} onChange={(event) => setDateConfirmed(event.target.checked)} />
                <span>I confirm this is the event date shown on the poster.</span>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
                Registration URL
                <Input type="url" maxLength={2048} value={registrationUrl} onChange={(event) => setRegistrationUrl(event.target.value)} placeholder="https://..." />
              </label>
            </div>
          </Panel>

          <Panel title="Participants">
            <div className="space-y-4">
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Participating branches *</legend>
                <p className="text-xs text-muted-foreground">Students in these branches will receive an in-app notification.</p>
                <BranchMultiSelect value={selectedBranches} onChange={setSelectedBranches} disabled={submitting} />
              </fieldset>
              <label className="flex items-start gap-3 rounded-lg border p-3">
                <input type="checkbox" checked={otherCollegesCanParticipate} onChange={(event) => setOtherCollegesCanParticipate(event.target.checked)} className="mt-1 accent-primary" />
                <span>
                  <span className="block text-sm font-medium">Other colleges can participate</span>
                  <span className="block text-xs text-muted-foreground">Mark this if students outside our college are eligible.</span>
                </span>
              </label>
            </div>
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Panel title="Poster">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 px-4 py-8 text-center hover:border-primary/50">
              <UploadCloud className="size-8 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-medium">{poster?.name ?? 'Upload contest poster'}</span>
              <span className="text-xs text-muted-foreground">PNG, JPEG, or WebP · up to 5 MB</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { void choosePoster(event.target.files?.[0]) }} />
            </label>
          </Panel>
          <div className="mt-4 flex gap-2">
            <Button variant="outline" className="flex-1" disabled={submitting} onClick={() => navigate({ name: 'student-events', tab: 'contest' })}>Cancel</Button>
            <Button className="flex-1" disabled={submitting} onClick={() => { void submitPost() }}>{submitting ? 'Posting…' : 'Post contest'}</Button>
          </div>
        </aside>
      </div>
    </div>
  )
}
