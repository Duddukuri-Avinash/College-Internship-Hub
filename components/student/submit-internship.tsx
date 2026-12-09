'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Clock, Plus, ShieldCheck, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FileDrop, PageHeader, Panel, VerifyBadge, selectClass } from '@/components/shared'
import { Field, TagInput } from '@/components/student/form-bits'
import { formatDate } from '@/lib/data'
import type { InternshipLinkPreviewResponse } from '@/lib/internship-link-preview-types'
import type { View } from '@/components/app-shell'
import { cn } from '@/lib/utils'

type Form = {
  company: string
  role: string
  description: string
  skills: string[]
  eligibility: string
  location: string
  mode: string
  duration: string
  stipend: string
  stipendMax: string
  url: string
  deadline: string
  evidenceType: string
  evidenceFile: string
}

const blank: Form = { company: '', role: '', description: '', skills: [], eligibility: '', location: '', mode: 'On-site', duration: '', stipend: '', stipendMax: '', url: '', deadline: '', evidenceType: 'Offer letter', evidenceFile: '' }
type AutoFillField = 'company' | 'role' | 'description' | 'skills' | 'location' | 'mode' | 'duration' | 'stipend' | 'stipendMax' | 'deadline' | 'eligibility'

const autoFillFieldNames: AutoFillField[] = [
  'company',
  'role',
  'description',
  'skills',
  'location',
  'mode',
  'duration',
  'stipend',
  'stipendMax',
  'deadline',
  'eligibility',
]

const timeline = [
  { label: 'Submitted', note: 'Sent to your faculty coordinator', done: true },
  { label: 'Faculty review', note: 'Usually within 3 working days', done: false },
  { label: 'Published to students', note: 'Listed as Self-Found once verified', done: false },
]

export function SubmitInternship({ navigate }: { navigate: (v: View) => void }) {
  const [f, setF] = useState<Form>(blank)
  const [evidence, setEvidence] = useState<File | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState<{ ref: string; form: Form; at: string } | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewMessage, setPreviewMessage] = useState('')
  const [posterName, setPosterName] = useState('')
  const automaticFields = useRef(new Set<AutoFillField>())
  const manualFields = useRef(new Set<AutoFillField>())
  const posterInput = useRef<HTMLInputElement>(null)
  const lastPreviewSource = useRef<'url' | 'poster' | null>(null)
  const skipInitialPreview = useRef(true)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    if (autoFillFieldNames.includes(k as AutoFillField)) {
      manualFields.current.add(k as AutoFillField)
      automaticFields.current.delete(k as AutoFillField)
    }
    setF((p) => ({ ...p, [k]: v }))
  }

  const applyPreview = useCallback((result: InternshipLinkPreviewResponse, source: 'url' | 'poster') => {
    const { preview, warning } = result
    lastPreviewSource.current = source
    const textFields: Exclude<AutoFillField, 'mode' | 'skills'>[] = [
      'company',
      'role',
      'description',
      'location',
      'duration',
      'stipend',
      'stipendMax',
      'deadline',
      'eligibility',
    ]
    setErrors((current) => {
      const next = { ...current }
      delete next.url
      for (const field of textFields) {
        if (preview[field]?.trim() && !manualFields.current.has(field)) delete next[field]
      }
      if (preview.skills && !manualFields.current.has('skills')) delete next.skills
      return next
    })
    setF((current) => {
      const next = { ...current }
      for (const field of textFields) {
        const value = preview[field]
        if (!value?.trim() || manualFields.current.has(field)) continue
        if (automaticFields.current.has(field) || !current[field].trim()) {
          next[field] = value
          automaticFields.current.add(field)
        }
      }
      const skills = preview.skills
        ?.split(/[,;\n•]+/)
        .map((skill) => skill.trim())
        .filter(Boolean)
      if (
        skills?.length
        && !manualFields.current.has('skills')
        && (automaticFields.current.has('skills') || !current.skills.length)
      ) {
        next.skills = [...new Set(skills)]
        automaticFields.current.add('skills')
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
    setPreviewMessage(warning ?? 'Available details were filled where possible. Review them before submitting.')
  }, [])

  useEffect(() => {
    if (skipInitialPreview.current) {
      skipInitialPreview.current = false
      return
    }
    if (!previewEnabled) return

    const url = f.url.trim()
    if (!url || url.length > 500) return
    let parsedUrl: URL
    try {
      parsedUrl = new URL(url)
    } catch {
      return
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return

    let active = true
    let controller: AbortController | null = null
    const timer = window.setTimeout(() => {
      controller = new AbortController()
      setPreviewLoading(true)
      setPreviewMessage('Reading details from the link…')
      void fetch('/api/faculty/opportunities/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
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
  }, [applyPreview, f.url, previewEnabled])

  const setUrl = (value: string) => {
    const previousUrl = f.url.trim()
    if (value.trim() !== previousUrl) {
      const previousAutomaticFields = new Set(automaticFields.current)
      const previousPreviewSource = lastPreviewSource.current
      automaticFields.current.clear()
      setF((current) => {
        const next = { ...current, url: value }
        for (const field of autoFillFieldNames) {
          if (!previousAutomaticFields.has(field) || manualFields.current.has(field)) continue
          if (previousPreviewSource === 'poster') continue
          if (field === 'mode') next.mode = 'On-site'
          else if (field === 'skills') next.skills = []
          else next[field] = ''
        }
        return next
      })
      lastPreviewSource.current = 'url'
      setPreviewEnabled(true)
    } else {
      setF((current) => ({ ...current, url: value }))
    }
    let canPreview = false
    try {
      const url = new URL(value.trim())
      canPreview = value.trim().length <= 500 && (url.protocol === 'http:' || url.protocol === 'https:')
    } catch {
      canPreview = false
    }
    setPreviewLoading(canPreview && value.trim() !== previousUrl)
    setPreviewMessage(canPreview && value.trim() !== previousUrl ? 'Checking link details…' : '')
    setErrors((current) => {
      const next = { ...current }
      delete next.url
      return next
    })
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

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (previewLoading) return
    const er: Record<string, string> = {}
    if (!f.company.trim()) er.company = 'Required'
    if (!f.role.trim()) er.role = 'Required'
    if (f.description.trim().length < 20) er.description = 'Add at least a short description (20 characters).'
    if (!f.skills.length) er.skills = 'Add at least one skill.'
    if (!f.location.trim()) er.location = 'Required'
    if (!f.duration.trim()) er.duration = 'Required'
    if (f.stipendMax && !f.stipend) er.stipendMax = 'Enter the minimum stipend first.'
    else if (f.stipend && f.stipendMax && Number(f.stipendMax) < Number(f.stipend)) er.stipendMax = 'Maximum stipend must be at least the minimum.'
    if (!f.url.trim()) er.url = 'An application link is required.'
    else if (!/^https?:\/\/.+\..+/.test(f.url.trim())) er.url = 'Enter a full link starting with https://'
    if (!f.deadline) er.deadline = 'Required'
    if (!evidence) er.evidence = 'Upload evidence so faculty can verify this internship.'
    setErrors(er)
    if (Object.keys(er).length || !evidence) return
    const evidenceFile = evidence
    setSubmitting(true)
    setSubmitError('')
    try {
      const body = new FormData()
      body.append('company', f.company)
      body.append('role', f.role)
      body.append('description', f.description)
      body.append('skills', JSON.stringify(f.skills))
      body.append('eligibility', f.eligibility)
      body.append('location', f.location)
      body.append('mode', f.mode)
      body.append('duration', f.duration)
      body.append('stipend', f.stipend)
      body.append('stipendMax', f.stipendMax)
      body.append('url', f.url)
      body.append('deadline', f.deadline)
      body.append('evidenceType', f.evidenceType)
      body.append('evidence', evidenceFile)

      const response = await fetch('/api/student/me/internships/self-found', {
        method: 'POST',
        body,
      })
      const result: { error?: unknown; reference?: unknown; submittedAt?: unknown } | null =
        await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(typeof result?.error === 'string' ? result.error : 'Unable to submit this internship.')
      }
      if (
        typeof result?.reference !== 'string'
        || typeof result.submittedAt !== 'string'
      ) {
        throw new Error('The submission was saved, but its confirmation could not be loaded.')
      }

      setSubmitted({
        ref: result.reference,
        form: { ...f, evidenceFile: evidenceFile.name },
        at: result.submittedAt,
      })
      setEvidence(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Unable to submit this internship.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    const s = submitted.form
    return (
      <>
        <PageHeader title="Self-Found Internship Submitted" description="Your faculty coordinator will verify the details and evidence." />
        <div className="grid gap-6 lg:grid-cols-3">
          <Panel className="lg:col-span-2">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-sm font-bold text-primary" aria-hidden="true">
                  {s.company.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <p className="font-semibold">{s.role}</p>
                  <p className="text-sm text-muted-foreground">{s.company}</p>
                </div>
              </div>
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning-foreground">
                  <Clock className="size-3" aria-hidden="true" /> Pending Verification
                </span>
                <span className="text-xs text-muted-foreground">
                  Ref {submitted.ref} · {formatDate(submitted.at)}
                </span>
              </div>
            </div>
            <dl className="mt-5 grid gap-x-6 gap-y-3 border-t pt-5 text-sm sm:grid-cols-2">
              {[
                ['Location', `${s.location} · ${s.mode}`],
                ['Duration', s.duration],
                ['Stipend', s.stipend ? `₹${Number(s.stipend).toLocaleString('en-IN')}${s.stipendMax ? `–₹${Number(s.stipendMax).toLocaleString('en-IN')}` : ''} / month` : 'Unpaid / not stated'],
                ['Deadline', formatDate(s.deadline)],
                ['Skills', s.skills.join(', ')],
                ['Eligibility', s.eligibility || 'Not specified'],
                ['Evidence', `${s.evidenceType}: ${s.evidenceFile}`],
                ['Application link', s.url || 'Not provided'],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="break-words font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setSubmitted(null)
                  setF(blank)
                  setEvidence(null)
                  automaticFields.current.clear()
                  manualFields.current.clear()
                  setSubmitError('')
                }}
              >
                <Plus /> Submit another
              </Button>
              <Button variant="outline" onClick={() => navigate({ name: 'my-internships' })}>
                Go to My Internships
              </Button>
            </div>
          </Panel>

          <Panel title="What happens next">
            <ol className="flex flex-col gap-4">
              {timeline.map((t, i) => (
                <li key={t.label} className="flex gap-3">
                  <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold', t.done ? 'border-success bg-success text-success-foreground' : i === 1 ? 'border-primary bg-accent text-primary' : 'border-border text-muted-foreground')}>
                    {t.done ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
                  </span>
                  <div>
                    <p className="text-sm font-medium">{t.label}</p>
                    <p className="text-xs text-muted-foreground">{t.note}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-5 flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              Companies never log in to InternHub. Verification is done only by college faculty.
            </div>
          </Panel>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Submit Self-Found Internship" description="Found an opportunity yourself? Share it for faculty verification so other eligible students can see it." />

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3" noValidate>
        {submitError && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive lg:col-span-3" role="alert">
            {submitError}
          </p>
        )}
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Panel title="Internship details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Company" htmlFor="sf-company" error={errors.company}>
                <Input id="sf-company" value={f.company} onChange={(e) => set('company', e.target.value)} placeholder="Company name" className="h-9" aria-invalid={!!errors.company || undefined} />
              </Field>
              <Field label="Role" htmlFor="sf-role" error={errors.role}>
                <Input id="sf-role" value={f.role} onChange={(e) => set('role', e.target.value)} placeholder="e.g. Backend Intern" className="h-9" aria-invalid={!!errors.role || undefined} />
              </Field>
              <Field label="Description" htmlFor="sf-desc" error={errors.description} className="sm:col-span-2">
                <Textarea id="sf-desc" rows={4} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="Responsibilities, team, selection process…" aria-invalid={!!errors.description || undefined} />
              </Field>
              <Field label="Skills required" htmlFor="sf-skills" error={errors.skills} className="sm:col-span-2" hint="Press Enter or comma to add.">
                <TagInput id="sf-skills" value={f.skills} onChange={(v) => set('skills', v)} placeholder="e.g. Python, SQL" />
              </Field>
              <Field label="Eligibility" htmlFor="sf-elig" className="sm:col-span-2" hint="Branches, year, minimum CGPA or anything else the company asks for.">
                <Input id="sf-elig" value={f.eligibility} onChange={(e) => set('eligibility', e.target.value)} placeholder="e.g. CSE / IT, 3rd or 4th year, CGPA 7+" className="h-9" />
              </Field>
              <Field label="Location" htmlFor="sf-loc" error={errors.location}>
                <Input id="sf-loc" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Bengaluru" className="h-9" aria-invalid={!!errors.location || undefined} />
              </Field>
              <Field label="Mode" htmlFor="sf-mode">
                <select id="sf-mode" className={selectClass} value={f.mode} onChange={(e) => set('mode', e.target.value)}>
                  <option>On-site</option>
                  <option>Remote</option>
                  <option>Hybrid</option>
                </select>
              </Field>
              <Field label="Duration" htmlFor="sf-dur" error={errors.duration}>
                <Input id="sf-dur" value={f.duration} onChange={(e) => set('duration', e.target.value)} placeholder="e.g. 8 weeks" className="h-9" aria-invalid={!!errors.duration || undefined} />
              </Field>
              <Field label="Minimum stipend (₹ / month)" htmlFor="sf-stipend">
                <Input id="sf-stipend" type="number" min={0} value={f.stipend} onChange={(e) => set('stipend', e.target.value)} placeholder="15000" className="h-9" />
              </Field>
              <Field label="Maximum stipend (optional)" htmlFor="sf-stipend-max" error={errors.stipendMax}>
                <Input id="sf-stipend-max" type="number" min={0} value={f.stipendMax} onChange={(e) => set('stipendMax', e.target.value)} placeholder="5000" className="h-9" aria-invalid={!!errors.stipendMax || undefined} />
              </Field>
              <Field label="Application URL (required)" htmlFor="sf-url" error={errors.url}>
                <div className="flex gap-2">
                  <Input id="sf-url" type="url" value={f.url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste an internship link" className="h-9 min-w-0 flex-1" aria-invalid={!!errors.url || undefined} />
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
                  <Button type="button" variant="outline" disabled={previewLoading || submitting} onClick={() => posterInput.current?.click()}>
                    <Upload /> Upload poster
                  </Button>
                </div>
                <span className="text-xs text-muted-foreground">
                  {posterName ? `Selected: ${posterName}. ` : ''}
                  Upload an image or PDF to fill details; the application URL is separate.
                </span>
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-2" role="status" aria-live="polite">
                {previewLoading ? 'Reading details from the link…' : previewMessage}
              </p>
              <Field label="Deadline" htmlFor="sf-deadline" error={errors.deadline}>
                <Input id="sf-deadline" type="date" value={f.deadline} onChange={(e) => set('deadline', e.target.value)} className="h-9" aria-invalid={!!errors.deadline || undefined} />
              </Field>
            </div>
          </Panel>

          <Panel title="Evidence">
            <div className="flex flex-col gap-4">
              <Field label="Evidence type" htmlFor="sf-evtype">
                <select id="sf-evtype" className={selectClass} value={f.evidenceType} onChange={(e) => set('evidenceType', e.target.value)}>
                  <option>Offer letter</option>
                  <option>Completion certificate</option>
                  <option>Email from company</option>
                  <option>Official job posting screenshot</option>
                  <option>Application confirmation</option>
                </select>
              </Field>
              <div className="flex flex-col gap-1.5">
                <FileDrop
                  label="Upload evidence"
                  hint="PDF, JPG or PNG up to 5 MB"
                  fileName={f.evidenceFile || undefined}
                  onFile={(file) => {
                    setEvidence(file)
                    set('evidenceFile', file.name)
                    setErrors((previous) => {
                      const next = { ...previous }
                      delete next.evidence
                      return next
                    })
                    setSubmitError('')
                  }}
                />
                {errors.evidence && (
                  <p className="text-xs text-destructive" role="alert">
                    {errors.evidence}
                  </p>
                )}
              </div>
            </div>
          </Panel>
        </div>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <Panel title="Review before you send">
            <div className="flex items-center gap-2">
              <VerifyBadge status="Pending" />
              <span className="text-xs text-muted-foreground">after submission</span>
            </div>
            <ul className="mt-4 flex flex-col gap-2 text-sm text-muted-foreground">
              <li>Your faculty coordinator reviews the details and evidence.</li>
              <li>Verified listings appear to eligible students as Self-Found.</li>
              <li>The company does not need an account or portal.</li>
            </ul>
            <Button type="submit" className="mt-5 w-full" disabled={submitting || previewLoading}>
              {submitting ? 'Submitting…' : previewLoading ? 'Reading link…' : 'Submit for verification'}
            </Button>
          </Panel>
        </div>
      </form>
    </>
  )
}
