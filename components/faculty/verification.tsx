'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Download, MessageSquareWarning, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Modal, PageHeader, VerifyBadge } from '@/components/shared'
import { formatDate, verificationQueue, type VerifyStatus } from '@/lib/data'
import { cn } from '@/lib/utils'

const tabs = [
  { key: 'Offer Letter', label: 'Offer Letters' },
  { key: 'Certificate', label: 'Certificates' },
  { key: 'Self-Found', label: 'Self-Found Internships' },
  { key: 'Experience', label: 'Student Experiences' },
  { key: 'Other Document', label: 'Other Documents' },
]

type Item = (typeof verificationQueue)[number]

function DocumentPreview({ documentId, fileName, mimeType }: { documentId: string; fileName: string; mimeType?: string | null }) {
  const url = `/api/faculty/documents/${encodeURIComponent(documentId)}/download`
  const normalizedType = mimeType?.toLowerCase() ?? ''
  const extension = fileName.split('.').pop()?.toLowerCase()
  const kind = normalizedType === 'application/pdf' || extension === 'pdf'
    ? 'pdf'
    : normalizedType === 'image/png' || normalizedType === 'image/jpeg' || ['png', 'jpg', 'jpeg'].includes(extension ?? '')
      ? 'image'
      : normalizedType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || extension === 'docx'
        ? 'docx'
        : 'other'
  const [docxText, setDocxText] = useState('')
  const [loading, setLoading] = useState(kind === 'docx')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (kind !== 'docx') {
      setLoading(false)
      return () => { active = false }
    }

    setLoading(true)
    setError('')
    void fetch(url, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load the original document.')
        const arrayBuffer = await response.arrayBuffer()
        const mammoth = await import('mammoth')
        const result = await mammoth.extractRawText({ arrayBuffer })
        return result.value
      })
      .then((text) => {
        if (active) setDocxText(text)
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to preview this document.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [kind, url])

  return (
    <section className="flex min-h-[55vh] min-w-0 flex-col overflow-hidden rounded-lg border bg-background md:h-full md:min-h-0">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" title={fileName}>{fileName}</p>
          <p className="text-xs text-muted-foreground">{mimeType || 'Unknown file type'}</p>
        </div>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted"
        >
          <Download className="size-3.5" aria-hidden="true" /> Open / download original
        </a>
      </header>
      <div className="min-h-0 flex-1 overflow-auto bg-muted/30">
        {kind === 'pdf' && (
          <iframe src={`${url}#view=FitH`} title={`Document preview: ${fileName}`} className="h-[65vh] min-h-[440px] w-full md:h-full md:min-h-0" />
        )}
        {kind === 'image' && (
          <div className="flex min-h-[55vh] items-center justify-center p-4 md:h-full">
            <img src={url} alt={`Document preview: ${fileName}`} className="max-h-full max-w-full object-contain" />
          </div>
        )}
        {kind === 'docx' && (
          loading ? (
            <p className="p-6 text-sm text-muted-foreground">Preparing document preview…</p>
          ) : error ? (
            <p className="p-6 text-sm text-destructive" role="alert">{error}</p>
          ) : (
            <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words p-6 font-sans text-sm leading-7 text-foreground">{docxText || 'This document contains no readable text.'}</pre>
          )
        )}
        {kind === 'other' && (
          <div className="flex min-h-[55vh] flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-sm font-medium">Preview is unavailable for this file type.</p>
            <p className="text-sm text-muted-foreground">Open the original document to review it.</p>
          </div>
        )}
      </div>
    </section>
  )
}

export function VerificationCenter() {
  const [tab, setTab] = useState('Offer Letter')
  const [items, setItems] = useState(verificationQueue)
  const [review, setReview] = useState<Item | null>(null)
  const [note, setNote] = useState('')
  const [confirmReject, setConfirmReject] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    void fetch('/api/faculty/verifications', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to load verification records.')
        return result as { verifications: typeof verificationQueue }
      })
      .then((result) => {
        if (active) setItems(result.verifications)
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to load verification records.')
      })
    return () => {
      active = false
    }
  }, [])

  const decide = async (status: VerifyStatus) => {
    if (!review) return
    setSaving(true)
    try {
      if (review.documentId) {
        const decision = status === 'Verified' ? 'verified' : status === 'Rejected' ? 'rejected' : 'additional_proof_required'
        const response = await fetch(`/api/faculty/verifications/${encodeURIComponent(review.documentId)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision, notes: note }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to save verification decision.')
      }
      setItems((prev) => prev.map((i) => (i.id === review.id ? { ...i, status } : i)))
      const msg = status === 'Verified' ? 'Document verified' : status === 'Rejected' ? 'Document rejected' : 'More information requested'
      toast[status === 'Verified' ? 'success' : status === 'Rejected' ? 'error' : 'warning'](msg, { description: `${review.student} has been notified.` })
      setReview(null)
      setNote('')
      setConfirmReject(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save verification decision.')
    } finally {
      setSaving(false)
    }
  }

  const rows = items.filter((i) => i.type === tab)
  const hasInternshipDetails = Boolean(review && (
    review.company || review.role || review.description || review.eligibility || review.applicationLink
    || review.mode || review.location || review.duration || review.deadline || review.stipend !== null && review.stipend !== undefined
  ))

  return (
    <>
      <PageHeader title="Verification Center" description="Review student-submitted documents. Every decision is recorded in the audit log." />

      <div className="flex gap-1 overflow-x-auto rounded-lg border bg-card p-1" role="tablist">
        {tabs.map((t) => {
          const count = items.filter((i) => i.type === t.key && i.status === 'Pending').length
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn('flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors', tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
            >
              {t.label}
              {count > 0 && <span className={cn('rounded-full px-1.5 text-xs tabular-nums', tab === t.key ? 'bg-primary-foreground/20' : 'bg-muted')}>{count}</span>}
            </button>
          )
        })}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Document / internship</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Submitted</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t hover:bg-muted/40">
                  <td className="px-4 py-3"><p className="font-medium">{r.student}</p><p className="text-xs text-muted-foreground">{r.regNo} · {r.branch}</p></td>
                  <td className="px-4 py-3">
                    <p>{r.company || 'Unlinked document'}</p>
                    <p className="text-xs text-muted-foreground">{r.role || r.documentTitle || r.file}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{r.documentType || r.type} · {r.file}</p>
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground sm:table-cell">{formatDate(r.submitted)}</td>
                  <td className="px-4 py-3"><VerifyBadge status={r.status} /></td>
                  <td className="px-4 py-3 text-right"><Button size="sm" variant="outline" onClick={() => setReview(r)}>Review</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Nothing to review here. All caught up.</p>}
      </div>

      <Modal
        open={!!review}
        onClose={() => { setReview(null); setConfirmReject(false) }}
        size="full"
        title={`Review ${review?.documentType?.toLowerCase() ?? 'document'}`}
        description={review ? `${review.student} · ${review.regNo} · ${review.documentTitle || review.file}` : ''}
        footer={
          confirmReject ? (
            <>
              <p className="mr-auto self-center text-sm text-destructive">Reject this document? The student will be notified.</p>
              <Button variant="outline" disabled={saving} onClick={() => setConfirmReject(false)}>Cancel</Button>
              <Button variant="destructive" disabled={saving} onClick={() => { void decide('Rejected') }}>Confirm reject</Button>
            </>
          ) : (
            <>
              <Button variant="destructive" disabled={saving} onClick={() => setConfirmReject(true)}><XCircle /> Reject</Button>
              <Button variant="outline" disabled={saving || !note.trim()} onClick={() => { void decide('Additional Proof Required') }}><MessageSquareWarning /> Request More Information</Button>
              <Button className="bg-success text-success-foreground hover:bg-success/90" disabled={saving} onClick={() => { void decide('Verified') }}><CheckCircle2 /> {saving ? 'Saving…' : 'Verify'}</Button>
            </>
          )
        }
      >
        {review && (
          <div className="grid min-h-0 gap-4 md:h-full md:grid-cols-[minmax(0,2fr)_minmax(360px,0.9fr)]">
            {review.documentId ? (
              <DocumentPreview documentId={review.documentId} fileName={review.file} mimeType={review.mimeType} />
            ) : (
              <div className="flex min-h-[55vh] items-center justify-center rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                The original file is not attached to this review record.
              </div>
            )}
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
              <div className="rounded-lg border p-3">
                <p className="mb-2 text-sm font-semibold">Document details</p>
                <dl className="flex flex-col gap-2 text-xs">
                  <div><dt className="text-muted-foreground">Document title</dt><dd className="mt-0.5 break-words font-medium">{review.documentTitle || 'Not provided'}</dd></div>
                  <div><dt className="text-muted-foreground">Document type</dt><dd className="mt-0.5 font-medium">{review.documentType || 'Not specified'}</dd></div>
                  <div><dt className="text-muted-foreground">File name</dt><dd className="mt-0.5 break-words font-medium">{review.file}</dd></div>
                  <div><dt className="text-muted-foreground">Student</dt><dd className="mt-0.5 font-medium">{review.student} · {review.regNo} · {review.branch}</dd></div>
                  <div><dt className="text-muted-foreground">Submitted</dt><dd className="mt-0.5 font-medium">{formatDate(review.submitted)}</dd></div>
                </dl>
              </div>
              {hasInternshipDetails && (
                <div className="rounded-lg border p-3">
                  <p className="mb-2 text-sm font-semibold">Submitted internship details</p>
                  <dl className="flex flex-col gap-2 text-xs">
                    {review.company && <div><dt className="text-muted-foreground">Company</dt><dd className="mt-0.5 font-medium">{review.company}</dd></div>}
                    {review.role && <div><dt className="text-muted-foreground">Role</dt><dd className="mt-0.5 font-medium">{review.role}</dd></div>}
                    {review.description && <div><dt className="text-muted-foreground">Description</dt><dd className="mt-0.5 whitespace-pre-wrap">{review.description}</dd></div>}
                    {review.eligibility && <div><dt className="text-muted-foreground">Eligibility</dt><dd className="mt-0.5">{review.eligibility}</dd></div>}
                    {(review.location || review.mode) && <div><dt className="text-muted-foreground">Location and mode</dt><dd className="mt-0.5">{[review.location, review.mode].filter(Boolean).join(' · ')}</dd></div>}
                    {review.duration && <div><dt className="text-muted-foreground">Duration</dt><dd className="mt-0.5">{review.duration}</dd></div>}
                    {review.deadline && <div><dt className="text-muted-foreground">Application deadline</dt><dd className="mt-0.5">{formatDate(review.deadline)}</dd></div>}
                    {review.stipend !== null && review.stipend !== undefined && <div><dt className="text-muted-foreground">Monthly stipend</dt><dd className="mt-0.5">{review.stipend ? `₹${review.stipend.toLocaleString('en-IN')}${review.stipendMax ? `–₹${review.stipendMax.toLocaleString('en-IN')}` : ''}` : 'Unpaid / not stated'}</dd></div>}
                  </dl>
                  {review.applicationLink && (
                    <a href={review.applicationLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center text-xs font-medium text-primary hover:underline">
                      Review application listing
                    </a>
                  )}
                </div>
              )}
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Current status</dt><dd className="font-medium">{review.status}</dd></div>
              </dl>
              {['Offer Letter', 'Certificate'].includes(review.documentType ?? '') && (
                <div className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                  Checklist: company letterhead, student name &amp; reg. no., dates, signature or official HR email.
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="note">Note to student</Label>
                <Textarea id="note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Required when requesting more information" />
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
