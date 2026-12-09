'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Save, Upload, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Modal, PageHeader, Panel, selectClass } from '@/components/shared'
import { MultiSelectDropdown } from '@/components/shared/multi-select-dropdown'
import type { View } from '@/components/app-shell'
import { useFacultyStore } from '@/components/faculty/faculty-store'
import { type Mode } from '@/lib/data'
import { TODAY, type OppStatus, type Opportunity } from '@/lib/faculty-data'
import type { InternshipLinkPreviewResponse } from '@/lib/internship-link-preview-types'
import { BranchMultiSelect } from '@/components/shared/branch-multi-select'

type FormState = { company: string; role: string; duration: string; mode: Mode; location: string; stipend: string; stipendMax: string; deadline: string; skills: string; description: string; link: string }
type AutoFillField = Exclude<keyof FormState, 'link'>
type Errors = Partial<Record<keyof FormState | 'eligibility', string>>

const empty: FormState = { company: '', role: '', duration: '', mode: 'On-site', location: '', stipend: '', stipendMax: '', deadline: '', skills: '', description: '', link: '' }

function FieldError({ msg }: { msg?: string }) {
  return msg ? <p className="text-xs text-destructive" role="alert">{msg}</p> : null
}

export function PostOpportunity({ editId, navigate }: { editId?: string; navigate: (v: View) => void }) {
  const { opportunities, saveOpportunity } = useFacultyStore()
  const existing = editId ? opportunities.find((o) => o.id === editId) : undefined
  const [form, setForm] = useState<FormState>(() =>
    existing
      ? { company: existing.company, role: existing.role, duration: existing.duration, mode: existing.mode, location: existing.location, stipend: existing.stipend, stipendMax: existing.stipendMax, deadline: existing.deadline, skills: existing.skills, description: existing.description, link: existing.link }
      : empty,
  )
  const [selected, setSelected] = useState<string[]>(existing?.branches ?? ['CSE', 'IT'])
  const [years, setYears] = useState<number[]>(existing?.years ?? [3])
  const [errors, setErrors] = useState<Errors>({})
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [eligible, setEligible] = useState(0)
  const [eligibilityLoading, setEligibilityLoading] = useState(true)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewMessage, setPreviewMessage] = useState('')
  const [posterName, setPosterName] = useState('')
  const automaticFields = useRef(new Set<AutoFillField>())
  const manualFields = useRef(new Set<AutoFillField>())
  const posterInput = useRef<HTMLInputElement>(null)
  const lastPreviewSource = useRef<'url' | 'poster' | null>(null)
  const skipInitialPreview = useRef(true)

  const applyPreview = useCallback((result: InternshipLinkPreviewResponse, source: 'url' | 'poster') => {
    const { preview, warning } = result
    lastPreviewSource.current = source
    const textFields: (keyof Omit<FormState, 'link' | 'mode'>)[] = [
      'company',
      'role',
      'location',
      'duration',
      'stipend',
      'stipendMax',
      'deadline',
      'skills',
      'description',
    ]
    setErrors((current) => {
      const next = { ...current, link: undefined }
      for (const field of textFields) {
        if (preview[field] && !manualFields.current.has(field)) next[field] = undefined
      }
      if (preview.mode && !manualFields.current.has('mode')) next.mode = undefined
      return next
    })
    setForm((current) => {
      const next = { ...current }
      for (const field of textFields) {
        const value = preview[field]
        if (!value?.trim() || manualFields.current.has(field)) continue
        if (automaticFields.current.has(field) || !current[field].trim()) {
          next[field] = value
          automaticFields.current.add(field)
        }
      }
      if (
        preview.mode
        && !manualFields.current.has('mode')
        && (automaticFields.current.has('mode') || current.mode === 'On-site')
      ) {
        next.mode = preview.mode
        automaticFields.current.add('mode')
      }
      return next
    })
    const message = warning ?? 'Available details were filled where possible. Review them before publishing.'
    setPreviewMessage(
      preview.eligibility
        ? `${message} Eligibility details were detected; choose the matching branches and years below.`
        : message,
    )
  }, [])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const query = new URLSearchParams({ eligible: '1' })
    selected.forEach((branch) => query.append('branch', branch))
    years.forEach((year) => query.append('year', String(year)))
    setEligibilityLoading(true)
    void fetch(`/api/faculty/opportunities?${query}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Unable to count eligible students.')
        return result as { eligible: number }
      })
      .then((result) => {
        if (active) setEligible(result.eligible)
      })
      .catch((error: unknown) => {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) {
          toast.error(error instanceof Error ? error.message : 'Unable to count eligible students.')
        }
      })
      .finally(() => {
        if (active) setEligibilityLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [selected, years])

  useEffect(() => {
    if (skipInitialPreview.current) {
      skipInitialPreview.current = false
      return
    }

    const link = form.link.trim()
    if (!link || link.length > 500) return
    let url: URL
    try {
      url = new URL(link)
    } catch {
      return
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return

    let active = true
    let controller: AbortController | null = null
    const timer = window.setTimeout(() => {
      controller = new AbortController()
      setPreviewLoading(true)
      setPreviewMessage('Reading details from the link…')
      void fetch('/api/faculty/opportunities/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: link }),
        signal: controller.signal,
      })
        .then(async (response) => {
          const result = await response.json()
          if (!response.ok) throw new Error(result.error ?? 'Could not read details from this link.')
          return result as InternshipLinkPreviewResponse
        })
        .then((result: InternshipLinkPreviewResponse) => {
          if (active) applyPreview(result, 'url')
        })
        .catch((error: unknown) => {
          if (active && !(error instanceof DOMException && error.name === 'AbortError')) {
            setPreviewMessage(error instanceof Error ? error.message : 'Could not read details from this link. You can enter them manually.')
          }
        })
        .finally(() => {
          if (active) setPreviewLoading(false)
        })
    }, 700)

    return () => {
      active = false
      window.clearTimeout(timer)
      controller?.abort()
    }
  }, [applyPreview, form.link])

  const set = (k: keyof FormState) => (e: { target: { value: string } }) => {
    if (k !== 'link') {
      manualFields.current.add(k)
      automaticFields.current.delete(k)
    }
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setErrors((x) => ({ ...x, [k]: undefined }))
  }
  const setLink = (value: string) => {
    const previousLink = form.link.trim()
    if (value.trim() !== previousLink) {
      const previousAutomaticFields = new Set(automaticFields.current)
      const previousPreviewSource = lastPreviewSource.current
      automaticFields.current.clear()
      setForm((current) => {
        const next = { ...current, link: value }
        if (previousPreviewSource === 'poster') return next
        if (previousAutomaticFields.has('company') && !manualFields.current.has('company')) next.company = ''
        if (previousAutomaticFields.has('role') && !manualFields.current.has('role')) next.role = ''
        if (previousAutomaticFields.has('duration') && !manualFields.current.has('duration')) next.duration = ''
        if (previousAutomaticFields.has('mode') && !manualFields.current.has('mode')) next.mode = 'On-site'
        if (previousAutomaticFields.has('location') && !manualFields.current.has('location')) next.location = ''
        if (previousAutomaticFields.has('stipend') && !manualFields.current.has('stipend')) next.stipend = ''
        if (previousAutomaticFields.has('stipendMax') && !manualFields.current.has('stipendMax')) next.stipendMax = ''
        if (previousAutomaticFields.has('deadline') && !manualFields.current.has('deadline')) next.deadline = ''
        if (previousAutomaticFields.has('skills') && !manualFields.current.has('skills')) next.skills = ''
        if (previousAutomaticFields.has('description') && !manualFields.current.has('description')) next.description = ''
        return next
      })
      lastPreviewSource.current = 'url'
    } else {
      setForm((current) => ({ ...current, link: value }))
    }
    let canPreview = false
    try {
      const url = new URL(value.trim())
      canPreview = value.trim().length <= 500 && (url.protocol === 'http:' || url.protocol === 'https:')
    } catch {
      canPreview = false
    }
    setPreviewLoading(canPreview && value.trim() !== previousLink)
    setPreviewMessage(canPreview && value.trim() !== previousLink ? 'Checking link details…' : '')
    setErrors((current) => ({ ...current, link: undefined }))
  }

  async function uploadPoster(file: File) {
    setPosterName(file.name)
    if (file.size > 5_000_000) {
      setPreviewMessage('Poster files must be 5 MB or smaller.')
      return
    }

    const body = new FormData()
    body.append('poster', file)
    setPreviewLoading(true)
    setPreviewMessage('Reading poster…')
    try {
      const response = await fetch('/api/faculty/opportunities/preview', { method: 'POST', body })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not read this poster.')
      applyPreview(result as InternshipLinkPreviewResponse, 'poster')
    } catch (error) {
      setPreviewMessage(error instanceof Error ? error.message : 'Could not read this poster. You can enter the details manually.')
    } finally {
      setPreviewLoading(false)
    }
  }

  const validate = (full: boolean) => {
    const e: Errors = {}
    if (!form.company.trim()) e.company = 'Company is required.'
    if (!form.role.trim()) e.role = 'Role is required.'
    if (full) {
      if (!form.duration.trim()) e.duration = 'Duration is required.'
      if (!form.location.trim()) e.location = 'Location is required.'
      if (!form.deadline) e.deadline = 'Choose an application deadline.'
      else if (form.deadline < TODAY) e.deadline = 'The deadline cannot be in the past.'
      if (form.stipend && Number(form.stipend) < 0) e.stipend = 'Stipend cannot be negative.'
      if (form.stipendMax && !form.stipend) e.stipendMax = 'Enter the minimum stipend first.'
      else if (form.stipendMax && Number(form.stipendMax) < Number(form.stipend)) e.stipendMax = 'Maximum stipend must be at least the minimum.'
      if (!selected.length || !years.length) e.eligibility = 'Select at least one branch and one year.'
    }
    if (form.link && !/^https?:\/\/\S+\.\S+/.test(form.link)) e.link = 'Enter a valid URL starting with https://'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const save = async (status: OppStatus) => {
    if (saving) return
    setSaving(true)
    const opportunity: Opportunity = {
      id: existing?.id ?? '',
      ...form,
      company: form.company.trim(),
      role: form.role.trim(),
      branches: selected,
      years: [...years].sort(),
      minCgpa: 0,
      status,
      eligible,
      interested: existing?.interested ?? [],
      postedOn: existing?.postedOn ?? TODAY,
    }

    try {
      const response = await fetch('/api/faculty/opportunities', {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(opportunity),
      })
      const result = await response.json() as {
        error?: string
        opportunity?: Opportunity
        notification?: { eligibleStudents: number; inAppSaved: number; emailsSent: number; emailsFailed: number }
      }
      if (!response.ok || !result.opportunity) {
        throw new Error(result.error ?? 'Could not save this opportunity.')
      }

      saveOpportunity(result.opportunity)
      if (status === 'Draft') {
        toast.success('Saved as draft', { description: 'Find it under Manage Opportunities.' })
      } else if (existing?.status === 'Active') {
        toast.success('Opportunity changes saved')
      } else {
        const delivery = result.notification
        const eligibleCount = delivery?.eligibleStudents ?? 0
        const deliveredCount = (delivery?.inAppSaved ?? 0) + (delivery?.emailsSent ?? 0)
        if (eligibleCount === 0) {
          toast.warning('Opportunity published, but no students match these criteria.')
        } else if (deliveredCount === 0) {
          toast.warning('Opportunity published, but no notifications were delivered.', {
            description: 'Notification preferences may be disabled, or delivery may have failed.',
          })
        } else if ((delivery?.emailsFailed ?? 0) > 0) {
          toast.warning('Opportunity published with partial notification delivery.', {
            description: `${delivery?.inAppSaved ?? 0} in-app notifications saved; ${delivery?.emailsSent ?? 0} emails sent; ${delivery?.emailsFailed ?? 0} emails failed.`,
          })
        } else {
          toast.success('Opportunity published', {
            description: `${delivery?.inAppSaved ?? 0} in-app notifications saved; ${delivery?.emailsSent ?? 0} emails sent to ${eligibleCount} eligible students.`,
          })
        }
      }
      navigate({ name: 'faculty-opportunities' })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save this opportunity.')
    } finally {
      setSaving(false)
    }
  }

  const isLive = existing?.status === 'Active'

  return (
    <>
      <PageHeader
        title={existing ? 'Edit Opportunity' : 'Post College Opportunity'}
        description={existing ? `${existing.company} · ${existing.role}` : 'Publish an internship and automatically notify every eligible student.'}
      />
      <form
        noValidate
        className="grid gap-6 lg:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (previewLoading) return
          if (validate(true)) setConfirm(true)
        }}
      >
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Panel title="Opportunity details">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5"><Label htmlFor="c">Company</Label><Input id="c" value={form.company} onChange={set('company')} placeholder="Company name" aria-invalid={!!errors.company || undefined} /><FieldError msg={errors.company} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="r">Role</Label><Input id="r" value={form.role} onChange={set('role')} placeholder="e.g. Software Engineering Intern" aria-invalid={!!errors.role || undefined} /><FieldError msg={errors.role} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="d">Duration</Label><Input id="d" value={form.duration} onChange={set('duration')} placeholder="8 weeks" aria-invalid={!!errors.duration || undefined} /><FieldError msg={errors.duration} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="m">Mode</Label><select id="m" value={form.mode} onChange={set('mode')} className={selectClass}><option>On-site</option><option>Remote</option><option>Hybrid</option></select></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="location">Location</Label><Input id="location" value={form.location} onChange={set('location')} placeholder="e.g. Nagpur" aria-invalid={!!errors.location || undefined} /><FieldError msg={errors.location} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="s">Minimum stipend (₹ / month)</Label><Input id="s" type="number" min={0} value={form.stipend} onChange={set('stipend')} placeholder="3000" aria-invalid={!!errors.stipend || undefined} /><FieldError msg={errors.stipend} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="smax">Maximum stipend (optional)</Label><Input id="smax" type="number" min={0} value={form.stipendMax} onChange={set('stipendMax')} placeholder="5000" aria-invalid={!!errors.stipendMax || undefined} /><FieldError msg={errors.stipendMax} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="dl">Application deadline</Label><Input id="dl" type="date" min={TODAY} value={form.deadline} onChange={set('deadline')} aria-invalid={!!errors.deadline || undefined} /><FieldError msg={errors.deadline} /></div>
              <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="sk">Required skills</Label><Input id="sk" value={form.skills} onChange={set('skills')} placeholder="Java, SQL, Spring Boot" /></div>
              <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="desc">Description</Label><Textarea id="desc" rows={4} value={form.description} onChange={set('description')} placeholder="Responsibilities, selection process…" /></div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="link">Application link</Label>
                <div className="flex gap-2">
                  <Input id="link" type="url" maxLength={500} value={form.link} onChange={(event) => setLink(event.target.value)} placeholder="Paste an application link" className="min-w-0 flex-1" aria-invalid={!!errors.link || undefined} />
                  <input
                    ref={posterInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/bmp,image/tiff,application/pdf"
                    className="sr-only"
                    aria-label="Choose an internship poster image or PDF"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void uploadPoster(file)
                    }}
                  />
                  <Button type="button" variant="outline" disabled={previewLoading || saving} onClick={() => posterInput.current?.click()}>
                    <Upload /> Upload poster
                  </Button>
                </div>
                <span className="text-xs text-muted-foreground">
                  {posterName ? `Selected: ${posterName}. ` : ''}
                  Upload an image or PDF to fill details; the application link is separate.
                </span>
                <FieldError msg={errors.link} />
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {previewLoading ? 'Reading details from the link…' : previewMessage}
                </p>
              </div>
            </div>
          </Panel>
          <Panel title="Eligibility criteria">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Branches</legend>
              <BranchMultiSelect
                value={selected}
                onChange={(value) => { setSelected(value); setErrors((current) => ({ ...current, eligibility: undefined })) }}
              />
            </fieldset>
            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-medium">Year of study</legend>
              <MultiSelectDropdown
                options={[1, 2, 3, 4].map((year) => ({ value: year, label: `Year ${year}` }))}
                value={years}
                onChange={(value) => { setYears(value); setErrors((current) => ({ ...current, eligibility: undefined })) }}
                allLabel="All years"
                placeholder="Select years"
              />
            </fieldset>
            <div className="mt-2"><FieldError msg={errors.eligibility} /></div>
          </Panel>
        </div>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <Panel title="Eligible students">
            <div className="flex items-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-xl bg-success/10 text-success"><Users className="size-5" aria-hidden="true" /></span>
              <div>
                <p className="text-3xl font-semibold tabular-nums" aria-live="polite">{eligibilityLoading ? '…' : eligible}</p>
                <p className="text-xs text-muted-foreground">matching student profiles</p>
              </div>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              {selected.length ? selected.join(', ') : 'No branches'} · Year {[...years].sort().join(', ') || '—'}
            </p>
            <Button type="submit" className="mt-5 w-full" disabled={saving || previewLoading}>
              <Bell /> {isLive ? 'Save changes' : 'Publish & notify students'}
            </Button>
            {!isLive && (
              <Button
                type="button"
                variant="outline"
                className="mt-2 w-full"
                disabled={saving || previewLoading}
                onClick={() => {
                  if (!validate(false)) return
                  void save('Draft')
                }}
              >
                <Save /> Save as draft
              </Button>
            )}
          </Panel>
        </div>
      </form>

      <Modal
        open={confirm}
        onClose={() => { if (!saving) setConfirm(false) }}
        title={isLive ? 'Save changes to this opportunity?' : 'Publish this opportunity?'}
        description={isLive ? 'The live listing will be updated for all eligible students.' : `${eligible} eligible students will be considered for notification according to their preferences.`}
        footer={
          <>
            <Button variant="outline" disabled={saving} onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              disabled={saving || previewLoading}
              onClick={() => { void save('Active') }}
            >
              {isLive ? 'Save changes' : 'Publish'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">The listing will appear with a &quot;College Opportunity&quot; badge for eligible students of R.V.R &amp; J.C College of Engineering.</p>
      </Modal>
    </>
  )
}
