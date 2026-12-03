'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Check, FileText, Plus, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { FileDrop, Modal, PageHeader, Panel, VerifyBadge } from '@/components/shared'
import { lifecycleStages, myInternships, type VerifyStatus } from '@/lib/data'
import { cn } from '@/lib/utils'
import { useStudentAccount } from '@/components/student/student-account-provider'
import type { View } from '@/components/app-shell'

function Lifecycle({ stage }: { stage: number }) {
  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:gap-0" aria-label="Internship lifecycle">
      {lifecycleStages.map((s, idx) => {
        const done = idx < stage
        const current = idx === stage
        return (
          <li key={s} className="flex flex-1 items-center gap-3 sm:flex-col sm:gap-2 sm:text-center">
            <div className="flex items-center sm:w-full">
              <span className={cn('hidden h-0.5 flex-1 sm:block', idx === 0 ? 'bg-transparent' : done || current ? 'bg-success' : 'bg-border')} />
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                  done ? 'border-success bg-success text-success-foreground' : current ? 'border-primary bg-accent text-primary' : 'border-border bg-card text-muted-foreground',
                )}
                aria-current={current ? 'step' : undefined}
              >
                {done ? <Check className="size-4" aria-hidden="true" /> : idx + 1}
              </span>
              <span className={cn('hidden h-0.5 flex-1 sm:block', idx === lifecycleStages.length - 1 ? 'bg-transparent' : done ? 'bg-success' : 'bg-border')} />
            </div>
            <span className={cn('text-xs', current ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{s}</span>
          </li>
        )
      })}
    </ol>
  )
}

export function MyInternships({ navigate }: { navigate: (view: View) => void }) {
  const { account, submitVerificationDocument } = useStudentAccount()
  const [upload, setUpload] = useState<null | { kind: 'offer' | 'certificate' | 'proof'; company?: string }>(null)
  const [uploadOptionsFor, setUploadOptionsFor] = useState<{ company?: string } | null>(null)
  const [file, setFile] = useState<File>()
  const [submitting, setSubmitting] = useState(false)

  const closeUpload = () => {
    setUpload(null)
    setFile(undefined)
    setSubmitting(false)
  }

  const openUploadOptions = (company?: string) => setUploadOptionsFor({ company })

  const chooseUpload = (kind: 'offer' | 'certificate') => {
    if (!uploadOptionsFor) return
    setUpload({ kind, company: uploadOptionsFor.company })
    setUploadOptionsFor(null)
    setFile(undefined)
  }

  async function submitDocument() {
    if (!file || !upload) return
    setSubmitting(true)
    try {
      const kind = upload.kind === 'offer' ? 'offer_letter' : upload.kind === 'certificate' ? 'certificate' : 'other'
      await submitVerificationDocument(file, kind)
      toast.success('Document submitted for faculty verification.')
      closeUpload()
    } catch (error) {
      console.error('Unable to submit document for verification:', error)
      toast.error(error instanceof Error ? error.message : 'Unable to submit document for verification.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="My Internships"
        description="Upload offer letters and certificates for faculty verification. Verified records appear on your academic profile."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => openUploadOptions()}>
              <Upload /> Upload internship document
            </Button>
            <Button onClick={() => navigate({ name: 'submit-internship' })}>
              <Plus /> Add internship
            </Button>
          </div>
        }
      />

      {myInternships.map((m) => {
        const offerStatus: VerifyStatus = m.offerStatus
        return (
          <Panel key={m.id}>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-lg bg-secondary text-sm font-bold text-primary" aria-hidden="true">
                  {m.company.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <h2 className="font-semibold">{m.role}</h2>
                  <p className="text-sm text-muted-foreground">
                    {m.company} · {m.period} · Mentor: {m.mentor}
                  </p>
                </div>
              </div>
            </div>

            <Lifecycle stage={m.stage} />

            {offerStatus === 'Additional Proof Required' && (
              <div className="mt-5 flex flex-col gap-3 rounded-lg border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center" role="alert">
                <AlertTriangle className="size-5 shrink-0 text-orange-600" aria-hidden="true" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-orange-800">Additional Information Required</p>
                  <p className="text-sm text-orange-800/80">{m.facultyNote}</p>
                </div>
                <Button onClick={() => setUpload({ kind: 'proof', company: m.company })}>
                  <Upload /> Upload Additional Proof
                </Button>
              </div>
            )}

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <DocRow label="Offer letter" status={offerStatus} file={`${m.company.toLowerCase()}_offer_letter.pdf`} />
              {m.certificateStatus ? (
                <DocRow label="Completion certificate" status={m.certificateStatus} file={`${m.company.toLowerCase()}_certificate.pdf`} />
              ) : (
                <button onClick={() => openUploadOptions(m.company)} className="flex items-center gap-3 rounded-lg border border-dashed p-3 text-left text-sm text-muted-foreground hover:border-primary/40 hover:text-foreground">
                  <Upload className="size-4" aria-hidden="true" /> Upload completion certificate after internship ends
                </button>
              )}
            </div>
          </Panel>
        )
      })}
      {myInternships.length === 0 && (
        <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No internship records are available for your account yet.
        </p>
      )}

      <Modal
        open={uploadOptionsFor !== null}
        onClose={() => setUploadOptionsFor(null)}
        title="Choose an internship document"
        description={uploadOptionsFor?.company
          ? `Select the document you want to upload for ${uploadOptionsFor.company}.`
          : 'Select which document you want to upload for faculty review.'}
        footer={<Button variant="outline" onClick={() => setUploadOptionsFor(null)}>Cancel</Button>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Button variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => chooseUpload('offer')}>
            <Upload /> Upload internship offer letter
          </Button>
          <Button variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => chooseUpload('certificate')}>
            <Upload /> Upload certificate of completion
          </Button>
        </div>
      </Modal>

      <Modal
        open={!!upload}
        onClose={closeUpload}
        size="full"
        title={upload?.kind === 'certificate' ? 'Upload completion certificate' : upload?.kind === 'proof' ? 'Upload additional proof' : 'Upload offer letter'}
        description={`${upload?.company ? `${upload.company} · ` : ''}Documents are reviewed by your department internship coordinator.`}
        footer={
          <>
            <Button variant="outline" onClick={closeUpload}>Cancel</Button>
            <Button
              disabled={!file || submitting}
              onClick={() => { void submitDocument() }}
            >
              {submitting ? 'Submitting…' : 'Submit for verification'}
            </Button>
          </>
        }
      >
        <div className="grid min-h-0 gap-4 md:h-full md:grid-cols-[minmax(260px,0.7fr)_minmax(0,1.5fr)]">
          <div className="flex flex-col justify-center">
            <FileDrop label="Click to choose a file" fileName={file?.name} onFile={setFile} />
          </div>
          {file ? (
            <SelectedDocumentPreview
              file={file}
              kind={upload?.kind ?? 'offer'}
              company={upload?.company}
              student={account ? `${account.fullName} · ${account.rollNumber}` : 'Student details unavailable'}
            />
          ) : (
            <div className="flex min-h-[55vh] items-center justify-center rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
              Select a file to see a preview here.
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}

function SelectedDocumentPreview({ file, kind, company, student }: {
  file: File
  kind: 'offer' | 'certificate' | 'proof'
  company?: string
  student: string
}) {
  const [previewUrl, setPreviewUrl] = useState('')
  const extension = file.name.split('.').pop()?.toLowerCase()
  const isPdf = file.type === 'application/pdf' || extension === 'pdf'
  const isImage = file.type.startsWith('image/') || ['png', 'jpg', 'jpeg'].includes(extension ?? '')
  const documentType = kind === 'offer' ? 'Offer letter' : kind === 'certificate' ? 'Completion certificate' : 'Additional proof'

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  return (
    <section className="flex min-h-[55vh] min-w-0 flex-col overflow-hidden rounded-lg border bg-background md:h-full md:min-h-0">
      <header className="shrink-0 border-b bg-card px-4 py-3">
        <p className="truncate text-sm font-semibold" title={file.name}>{file.name}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {documentType} · {(file.size / (1024 * 1024)).toFixed(2)} MB
        </p>
      </header>
      <dl className="grid shrink-0 gap-x-4 gap-y-1 border-b px-4 py-3 text-xs sm:grid-cols-2">
        {company && <div><dt className="text-muted-foreground">Company</dt><dd className="font-medium">{company}</dd></div>}
        <div><dt className="text-muted-foreground">Student</dt><dd className="font-medium">{student}</dd></div>
        <div><dt className="text-muted-foreground">Status</dt><dd className="font-medium">Ready to submit</dd></div>
      </dl>
      <div className="min-h-0 flex-1 overflow-auto bg-muted/30">
        {previewUrl && isPdf && (
          <iframe src={`${previewUrl}#view=FitH`} title={`Document preview: ${file.name}`} className="h-[55vh] min-h-[420px] w-full md:h-full md:min-h-0" />
        )}
        {previewUrl && isImage && (
          <div className="flex min-h-[55vh] items-center justify-center p-4 md:h-full">
            <img src={previewUrl} alt={`Document preview: ${file.name}`} className="max-h-full max-w-full object-contain" />
          </div>
        )}
        {!isPdf && !isImage && (
          <div className="flex min-h-[55vh] items-center justify-center p-6 text-center text-sm text-muted-foreground">
            A preview is not available for this file type.
          </div>
        )}
      </div>
    </section>
  )
}

function DocRow({ label, status, file }: { label: string; status: VerifyStatus; file: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border p-3">
      <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{file}</p>
      </div>
      <VerifyBadge status={status} />
    </div>
  )
}
