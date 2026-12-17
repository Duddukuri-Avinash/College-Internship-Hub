'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CalendarDays, ClipboardCheck, Plus, Save, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PageHeader, Panel } from '@/components/shared'
import { HackathonAttendance } from '@/components/faculty/hackathon-attendance'
import { MAX_HACKATHON_IMAGE_SIZE_BYTES } from '@/lib/hackathon-image'
import type { Hackathon, HackathonStatus } from '@/lib/hackathons'

type HackathonForm = {
  title: string
  organizer: string
  description: string
  eventDate: string
  registrationDeadline: string
  venue: string
  backgroundImage: File | null
  backgroundImageUrl: string | null
  audience: string
  cashPrize: string
  grantDetails: string
  supportDetails: string
  maxTeamSize: string
  registrationFee: string
  expoFee: string
  registrationUrl: string
  problemStatementsUrl: string
  eventWebsiteUrl: string
  contactPhone: string
  contactEmail: string
  callToAction: string
  status: HackathonStatus
}

const emptyForm: HackathonForm = {
  title: '',
  organizer: '',
  description: '',
  eventDate: '',
  registrationDeadline: '',
  venue: '',
  backgroundImage: null,
  backgroundImageUrl: null,
  audience: '',
  cashPrize: '',
  grantDetails: '',
  supportDetails: '',
  maxTeamSize: '',
  registrationFee: '',
  expoFee: '',
  registrationUrl: '',
  problemStatementsUrl: '',
  eventWebsiteUrl: '',
  contactPhone: '',
  contactEmail: '',
  callToAction: '',
  status: 'Draft',
}

function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function toForm(hackathon: Hackathon): HackathonForm {
  return {
    ...hackathon,
    backgroundImage: null,
    cashPrize: hackathon.cashPrize === null ? '' : String(hackathon.cashPrize),
    maxTeamSize: hackathon.maxTeamSize === null ? '' : String(hackathon.maxTeamSize),
    registrationFee: hackathon.registrationFee === null ? '' : String(hackathon.registrationFee),
    expoFee: hackathon.expoFee === null ? '' : String(hackathon.expoFee),
  }
}

function dateLabel(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function FacultyHackathons() {
  const [hackathons, setHackathons] = useState<Hackathon[]>([])
  const [attendanceHackathon, setAttendanceHackathon] = useState<Hackathon | null>(null)
  const [form, setForm] = useState<HackathonForm>(emptyForm)
  const backgroundImageInput = useRef<HTMLInputElement>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const today = new Date().toISOString().slice(0, 10)

  useEffect(() => {
    let active = true
    void fetch('/api/faculty/hackathons', { cache: 'no-store' })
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

  function update<K extends keyof HackathonForm>(key: K, value: HackathonForm[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    try {
      const { backgroundImage, ...hackathonDetails } = form
      const body = new FormData()
      body.set('hackathon', JSON.stringify(
        editingId ? { ...hackathonDetails, id: editingId } : hackathonDetails,
      ))
      if (backgroundImage) body.set('backgroundImage', backgroundImage)

      const response = await fetch('/api/faculty/hackathons', {
        method: editingId ? 'PATCH' : 'POST',
        body,
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to save the hackathon.')
      const saved = result.hackathon as Hackathon
      setHackathons((current) => [
        saved,
        ...current.filter((item) => item.id !== saved.id),
      ].sort((left, right) => left.eventDate.localeCompare(right.eventDate)))
      setForm(emptyForm)
      if (backgroundImageInput.current) backgroundImageInput.current.value = ''
      setEditingId(null)
      toast.success(editingId ? 'Hackathon updated.' : 'Hackathon saved.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save the hackathon.')
    } finally {
      setSaving(false)
    }
  }

  function edit(hackathon: Hackathon) {
    setEditingId(hackathon.id)
    setForm(toForm(hackathon))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEdit() {
    setEditingId(null)
    setForm(emptyForm)
    if (backgroundImageInput.current) backgroundImageInput.current.value = ''
  }

  async function deleteHackathon(hackathon: Hackathon) {
    if (!window.confirm(`Delete "${hackathon.title}"? This action cannot be undone.`)) return
    setDeletingId(hackathon.id)
    try {
      const response = await fetch(`/api/faculty/hackathons?id=${encodeURIComponent(hackathon.id)}`, {
        method: 'DELETE',
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to delete the hackathon.')
      setHackathons((current) => current.filter((item) => item.id !== hackathon.id))
      if (editingId === hackathon.id) cancelEdit()
      toast.success('Hackathon deleted.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete the hackathon.')
    } finally {
      setDeletingId(null)
    }
  }

  if (attendanceHackathon) {
    return <HackathonAttendance hackathon={attendanceHackathon} onBack={() => setAttendanceHackathon(null)} />
  }

  return (
    <>
      <PageHeader
        title="Hackathons"
        description="Post hackathon announcements for students, including dates, eligibility, prizes, fees, and registration links."
      />

      <Panel title={editingId ? 'Edit hackathon' : 'Post a hackathon'}>
        <form className="flex flex-col gap-4" onSubmit={(event) => { void submit(event) }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-title" label="Hackathon title">
              <Input id="hackathon-title" required maxLength={200} value={form.title} onChange={(event) => update('title', event.target.value)} />
            </Field>
            <Field id="hackathon-organizer" label="Organizer">
              <Input id="hackathon-organizer" required maxLength={200} value={form.organizer} onChange={(event) => update('organizer', event.target.value)} />
            </Field>
          </div>

          <Field id="hackathon-description" label="Description and invitation">
            <Textarea id="hackathon-description" required maxLength={10000} rows={4} value={form.description} onChange={(event) => update('description', event.target.value)} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-event-date" label="Event date">
              <Input id="hackathon-event-date" type="date" required value={form.eventDate} onChange={(event) => update('eventDate', event.target.value)} />
            </Field>
            <Field id="hackathon-registration-deadline" label="Last date for registration">
              <Input id="hackathon-registration-deadline" type="date" required value={form.registrationDeadline} onChange={(event) => update('registrationDeadline', event.target.value)} />
            </Field>
            <Field id="hackathon-venue" label="Venue">
              <Input id="hackathon-venue" required maxLength={300} value={form.venue} onChange={(event) => update('venue', event.target.value)} />
            </Field>
          </div>

          <Field id="hackathon-background-image" label="Hackathon background image" hint="Optional. Upload a PNG, JPEG, or WebP image up to 5 MB that belongs to this event.">
            <Input
              id="hackathon-background-image"
              ref={backgroundImageInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null
                if (file && file.size > MAX_HACKATHON_IMAGE_SIZE_BYTES) {
                  event.target.value = ''
                  toast.error('The background image must be 5 MB or smaller.')
                  return
                }
                update('backgroundImage', file)
              }}
            />
            {form.backgroundImage && (
              <p className="text-xs text-muted-foreground">Selected: {form.backgroundImage.name}</p>
            )}
            {!form.backgroundImage && form.backgroundImageUrl && (
              <img
                src={form.backgroundImageUrl}
                alt={`Current background for ${form.title || 'this hackathon'}`}
                className="mt-2 max-h-40 w-full rounded-md object-cover"
              />
            )}
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-audience" label="Who can participate?" hint="For example: students, faculty, innovators, and startups.">
              <Textarea id="hackathon-audience" maxLength={2000} rows={2} value={form.audience} onChange={(event) => update('audience', event.target.value)} />
            </Field>
            <Field id="hackathon-team-size" label="Maximum team size" hint="Include mentors in the count if applicable.">
              <Input id="hackathon-team-size" type="number" min={1} max={1000} value={form.maxTeamSize} onChange={(event) => update('maxTeamSize', event.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="hackathon-cash-prize" label="Cash prizes (₹)">
              <Input id="hackathon-cash-prize" type="number" min={0} step={1} value={form.cashPrize} onChange={(event) => update('cashPrize', event.target.value)} />
            </Field>
            <Field id="hackathon-registration-fee" label="Hackathon registration fee per team (₹)">
              <Input id="hackathon-registration-fee" type="number" min={0} step={1} value={form.registrationFee} onChange={(event) => update('registrationFee', event.target.value)} />
            </Field>
            <Field id="hackathon-expo-fee" label="Expo fee per team (₹)">
              <Input id="hackathon-expo-fee" type="number" min={0} step={1} value={form.expoFee} onChange={(event) => update('expoFee', event.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-grants" label="Grants or additional prizes" hint="Include eligibility conditions, if any.">
              <Textarea id="hackathon-grants" maxLength={500} rows={2} value={form.grantDetails} onChange={(event) => update('grantDetails', event.target.value)} />
            </Field>
            <Field id="hackathon-support" label="Mentorship and other support">
              <Textarea id="hackathon-support" maxLength={1000} rows={2} value={form.supportDetails} onChange={(event) => update('supportDetails', event.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-registration-url" label="Registration link" hint="Required before publishing.">
              <Input id="hackathon-registration-url" type="url" maxLength={1000} value={form.registrationUrl} onChange={(event) => update('registrationUrl', event.target.value)} />
            </Field>
            <Field id="hackathon-problem-url" label="Problem statements link">
              <Input id="hackathon-problem-url" type="url" maxLength={1000} value={form.problemStatementsUrl} onChange={(event) => update('problemStatementsUrl', event.target.value)} />
            </Field>
            <Field id="hackathon-website-url" label="Event website">
              <Input id="hackathon-website-url" type="url" maxLength={1000} value={form.eventWebsiteUrl} onChange={(event) => update('eventWebsiteUrl', event.target.value)} />
            </Field>
            <Field id="hackathon-call-to-action" label="Closing message">
              <Input id="hackathon-call-to-action" maxLength={500} value={form.callToAction} onChange={(event) => update('callToAction', event.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="hackathon-contact-phone" label="Contact phone">
              <Input id="hackathon-contact-phone" type="tel" maxLength={40} value={form.contactPhone} onChange={(event) => update('contactPhone', event.target.value)} />
            </Field>
            <Field id="hackathon-contact-email" label="Contact email">
              <Input id="hackathon-contact-email" type="email" maxLength={254} value={form.contactEmail} onChange={(event) => update('contactEmail', event.target.value)} />
            </Field>
          </div>

          <Field id="hackathon-status" label="Status">
            <select id="hackathon-status" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" value={form.status} onChange={(event) => update('status', event.target.value as HackathonStatus)}>
              <option value="Draft">Draft</option>
              <option value="Published">Published</option>
              <option value="Closed">Closed</option>
            </select>
          </Field>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              {editingId ? <Save /> : <Plus />}
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save hackathon'}
            </Button>
            {editingId && <Button type="button" variant="outline" disabled={saving} onClick={cancelEdit}>Cancel</Button>}
          </div>
        </form>
      </Panel>

      <Panel title="Your hackathons">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading hackathons…</p>
        ) : hackathons.length ? (
          <ul className="flex flex-col gap-3">
            {hackathons.map((hackathon) => (
              <li key={hackathon.id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium">{hackathon.title}</h2>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{hackathon.status}</span>
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                    <CalendarDays className="size-4" aria-hidden="true" /> {dateLabel(hackathon.eventDate)} · {hackathon.venue}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {hackathon.status === 'Published' && (
                    <Button type="button" variant="outline" onClick={() => setAttendanceHackathon(hackathon)}>
                      <ClipboardCheck aria-hidden="true" />
                      {hackathon.eventDate > today ? 'Preview attendance' : 'Record attendance'}
                    </Button>
                  )}
                  <Button type="button" variant="outline" disabled={deletingId === hackathon.id} onClick={() => edit(hackathon)}>
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    disabled={saving || deletingId !== null}
                    onClick={() => { void deleteHackathon(hackathon) }}
                  >
                    <Trash2 aria-hidden="true" />
                    {deletingId === hackathon.id ? 'Deleting…' : 'Delete'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg border border-dashed p-6 text-center">
            <Users className="mx-auto size-5 text-muted-foreground" aria-hidden="true" />
            <p className="mt-2 text-sm text-muted-foreground">No hackathons posted yet. Create a draft or publish an event using the form above.</p>
          </div>
        )}
      </Panel>
    </>
  )
}
