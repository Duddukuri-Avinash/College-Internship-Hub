'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, FileSpreadsheet, Plus, Save } from 'lucide-react'
import Papa from 'papaparse'
import readXlsxFile from 'read-excel-file/browser'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader, Panel } from '@/components/shared'
import {
  extractExternalAttendees,
  extractRollNumbers,
  getExternalAttendeeKey,
} from '@/lib/hackathon-attendance-import'
import type { Hackathon } from '@/lib/hackathons'

type AttendanceStudent = {
  id: number
  name: string
  rollNumber: string
  branch: string
  section: string | null
  attended: boolean
}

type ExternalAttendee = {
  key: number
  fullName: string
  collegeName: string
  department: string
  year: string
  teamName: string
}

type ExternalAttendeeInput = Omit<ExternalAttendee, 'key'>

type ImportSummary = {
  matched: number
  added: number
  unknownRollNumbers: string[]
  duplicateRollNumbers: string[]
}

type ExternalImportSummary = {
  added: number
  duplicatesSkipped: number
  invalidRows: string[]
}

const emptyExternalAttendee: ExternalAttendeeInput = {
  fullName: '',
  collegeName: '',
  department: '',
  year: '',
  teamName: '',
}

const maxImportSizeBytes = 5 * 1024 * 1024
function mergeStudents(current: AttendanceStudent[], incoming: AttendanceStudent[]) {
  const byId = new Map(current.map((student) => [student.id, student]))
  incoming.forEach((student) => {
    const previous = byId.get(student.id)
    byId.set(student.id, {
      ...student,
      attended: Boolean(previous?.attended || student.attended),
    })
  })
  return [...byId.values()].sort((left, right) => left.rollNumber.localeCompare(right.rollNumber))
}

export function HackathonAttendance({
  hackathon,
  onBack,
}: {
  hackathon: Hackathon
  onBack: () => void
}) {
  const endpoint = `/api/faculty/hackathons/${hackathon.id}/attendance`
  const isBeforeEvent = hackathon.eventDate > new Date().toISOString().slice(0, 10)
  const fileInput = useRef<HTMLInputElement>(null)
  const externalFileInput = useRef<HTMLInputElement>(null)
  const [students, setStudents] = useState<AttendanceStudent[] | null>(null)
  const [rollNumber, setRollNumber] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [externalAttendees, setExternalAttendees] = useState<ExternalAttendee[]>([])
  const [externalForm, setExternalForm] = useState<ExternalAttendeeInput>(emptyExternalAttendee)
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null)
  const [externalImportSummary, setExternalImportSummary] = useState<ExternalImportSummary | null>(null)
  const [error, setError] = useState('')
  const nextExternalKey = useRef(-1)

  useEffect(() => {
    let active = true
    void fetch(endpoint, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json() as {
          students?: AttendanceStudent[]
          externalAttendees?: ExternalAttendeeInput[]
          error?: string
          detail?: string
        }
        if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to load saved attendance.')
        if (!Array.isArray(result.students) || !Array.isArray(result.externalAttendees)) {
          throw new Error('The saved attendance response is invalid.')
        }
        return result
      })
      .then((result) => {
        if (!active) return
        setStudents(result.students ?? [])
        setExternalAttendees((result.externalAttendees ?? []).map((attendee) => ({
          ...attendee,
          key: nextExternalKey.current--,
        })))
      })
      .catch((cause: unknown) => {
        if (!active) return
        const message = cause instanceof Error ? cause.message : 'Unable to load saved attendance.'
        setError(message)
        toast.error(message)
      })
    return () => {
      active = false
    }
  }, [endpoint])

  async function lookupRollNumbers(rollNumbers: string[]) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rollNumbers }),
    })
    const result = await response.json() as {
      students?: AttendanceStudent[]
      unknownRollNumbers?: string[]
      error?: string
      detail?: string
    }
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to look up roll numbers.')
    if (!Array.isArray(result.students) || !Array.isArray(result.unknownRollNumbers)) {
      throw new Error('The roll number lookup response is invalid.')
    }
    return result
  }

  async function readSpreadsheetRows(file: File): Promise<unknown[][]> {
    if (file.size > maxImportSizeBytes) throw new Error('The spreadsheet must be 5 MB or smaller.')
    const extension = file.name.toLowerCase().split('.').pop()
    if (extension === 'csv') {
      return new Promise<unknown[][]>((resolve, reject) => {
        Papa.parse<unknown[]>(file, {
          skipEmptyLines: 'greedy',
          complete: (result) => {
            const issue = result.errors[0]
            if (issue) {
              reject(new Error(`Could not read the CSV file: ${issue.message}`))
              return
            }
            resolve(result.data)
          },
          error: reject,
        })
      })
    }
    if (extension === 'xlsx') {
      const sheets = await readXlsxFile(file)
      return sheets[0]?.data ?? []
    }
    throw new Error('Choose an Excel (.xlsx) or CSV file.')
  }

  async function findStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = rollNumber.trim()
    if (!value || isBeforeEvent || students === null) return
    setLookingUp(true)
    setError('')
    setImportSummary(null)
    try {
      const result = await lookupRollNumbers([value])
      const student = result.students?.[0]
      if (!student) {
        const message = `No active student was found with roll number "${value}".`
        setError(message)
        toast.error(message)
        return
      }
      const alreadyAdded = students?.some((saved) => saved.id === student.id)
      if (alreadyAdded) {
        toast.info(`${student.rollNumber} is already in the attendance list.`)
      } else {
        setStudents((current) => mergeStudents(current ?? [], [student]))
        toast.success(`${student.name} · ${student.branch}${student.section ? ` · Section ${student.section}` : ''} added for review.`)
      }
      setRollNumber('')
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to look up the roll number.'
      setError(message)
      toast.error(message)
    } finally {
      setLookingUp(false)
    }
  }

  async function importSpreadsheet(file: File) {
    setUploading(true)
    setError('')
    setImportSummary(null)
    try {
      const rows = await readSpreadsheetRows(file)
      const { rollNumbers, duplicateRollNumbers } = extractRollNumbers(rows)

      const result = await lookupRollNumbers(rollNumbers)
      const matches = result.students ?? []
      const existingIds = new Set((students ?? []).map((student) => student.id))
      const added = matches.filter((student) => !existingIds.has(student.id)).length
      setStudents((current) => mergeStudents(current ?? [], matches))
      setImportSummary({
        matched: matches.length,
        added,
        unknownRollNumbers: result.unknownRollNumbers ?? [],
        duplicateRollNumbers,
      })
      toast.success(`${added} new matched student${added === 1 ? '' : 's'} ready for review. Save attendance to confirm.`)
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to read the spreadsheet.'
      setError(message)
      toast.error(message)
    } finally {
      setUploading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function importExternalSpreadsheet(file: File) {
    setUploading(true)
    setError('')
    setExternalImportSummary(null)
    try {
      const rows = await readSpreadsheetRows(file)
      const parsed = extractExternalAttendees(rows)
      const existingKeys = new Set((externalAttendees ?? []).map((attendee) => getExternalAttendeeKey(attendee)))
      const newAttendees = parsed.attendees.filter((attendee) => !existingKeys.has(getExternalAttendeeKey(attendee)))
      const duplicatesSkipped = parsed.duplicateRows.length + parsed.attendees.length - newAttendees.length
      setExternalAttendees((current) => [
        ...current,
        ...newAttendees.map(({ rowNumber: _rowNumber, ...attendee }) => ({
          ...attendee,
          key: nextExternalKey.current--,
        })),
      ])
      setExternalImportSummary({
        added: newAttendees.length,
        duplicatesSkipped,
        invalidRows: parsed.invalidRows,
      })
      toast.success(`${newAttendees.length} outside-college attendee${newAttendees.length === 1 ? '' : 's'} staged for review. Save attendance to confirm.`)
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to read the outside-attendee spreadsheet.'
      setError(message)
      toast.error(message)
    } finally {
      setUploading(false)
      if (externalFileInput.current) externalFileInput.current.value = ''
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob(['Roll Number\r\n'], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'hackathon-attendance-template.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  function addExternalAttendee() {
    if (!externalForm.fullName.trim() || !externalForm.collegeName.trim()) return
    const attendee = {
      fullName: externalForm.fullName.trim(),
      collegeName: externalForm.collegeName.trim(),
      department: externalForm.department.trim(),
      year: externalForm.year.trim(),
      teamName: externalForm.teamName.trim(),
    }
    const attendeeKey = getExternalAttendeeKey(attendee)
    if (externalAttendees.some((existing) => getExternalAttendeeKey(existing) === attendeeKey)) {
      toast.info('This outside-college attendee is already in the list.')
      return
    }
    setExternalAttendees((current) => [...current, {
      ...attendee,
      key: nextExternalKey.current--,
    }])
    setExternalForm(emptyExternalAttendee)
  }

  async function saveAttendance() {
    if (isBeforeEvent || students === null) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          studentIds: students.map((student) => student.id),
          externalAttendees: externalAttendees.map(({ key: _key, ...attendee }) => attendee),
        }),
      })
      const result = await response.json() as { attendedCount?: number; error?: string; detail?: string }
      if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to save attendance.')
      setStudents((current) => current?.map((student) => ({ ...student, attended: true })) ?? null)
      toast.success(`Attendance saved for ${result.attendedCount ?? students.length + externalAttendees.length} attendees.`)
      setImportSummary(null)
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to save attendance.'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  function removeStudent(id: number) {
    setStudents((current) => current?.filter((student) => student.id !== id) ?? null)
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Hackathon attendance"
        description={`${hackathon.title} · ${new Date(`${hackathon.eventDate}T00:00:00`).toLocaleDateString('en-IN')} · ${hackathon.venue}`}
        actions={<Button type="button" variant="outline" onClick={onBack}><ArrowLeft /> Back to Hackathons</Button>}
      />

      {isBeforeEvent && (
        <p className="rounded-lg border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          Preview only. You can open this attendance page before the event, but roll-number lookup, imports, and saving are enabled on or after the Hackathon date.
        </p>
      )}
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <Panel title="Add InternHub students">
        <div className="flex flex-col gap-5">
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { void findStudent(event) }}>
            <Input
              value={rollNumber}
              onChange={(event) => setRollNumber(event.target.value)}
              maxLength={30}
              placeholder="Enter student roll number"
              aria-label="Student roll number"
              disabled={isBeforeEvent || students === null || lookingUp || uploading || saving}
            />
            <Button type="submit" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving || !rollNumber.trim()}>
              {lookingUp ? 'Looking up…' : 'Find and add'}
            </Button>
          </form>

          <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">Upload an attendance spreadsheet</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload Excel (.xlsx) or CSV with a “Roll Number” column. Matched students are staged for review; nothing is saved until you confirm.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                <FileSpreadsheet /> Download template
              </Button>
            </div>
            <Input
              ref={fileInput}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              aria-label="Upload student attendance Excel or CSV file"
              disabled={isBeforeEvent || students === null || uploading || lookingUp || saving}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void importSpreadsheet(file)
              }}
            />
            {uploading && <p className="text-xs text-muted-foreground">Reading roll numbers and checking student records…</p>}
          </div>

          {importSummary && (
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p>
                {importSummary.matched} matched, {importSummary.added} new attendance entries staged for review.
                {' '}Click Save attendance to confirm.
              </p>
              {importSummary.duplicateRollNumbers.length > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Duplicate roll numbers skipped: {importSummary.duplicateRollNumbers.join(', ')}
                </p>
              )}
              {importSummary.unknownRollNumbers.length > 0 && (
                <p className="mt-2 text-xs text-destructive">
                  Not found and skipped: {importSummary.unknownRollNumbers.join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </Panel>

      <Panel title={`InternHub students · ${students?.length ?? 0}`}>
        {students === null ? (
          <p className="text-sm text-muted-foreground">Loading saved attendance…</p>
        ) : students.length ? (
          <ul className="divide-y rounded-lg border">
            {students.map((student) => (
              <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div>
                  <p className="font-medium">{student.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {student.rollNumber} · {student.branch}{student.section ? ` · Section ${student.section}` : ''}
                    {student.attended ? ' · Already saved' : ' · Ready to save'}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" disabled={saving || uploading || lookingUp || isBeforeEvent} onClick={() => removeStudent(student.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No student roll numbers added yet. Enter one above or upload a spreadsheet.</p>}
      </Panel>

      <Panel title={`Outside-college attendees · ${externalAttendees.length}`}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Upload spreadsheet</h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([
                    'Full Name,College Name,Department/Course,Year of Study,Team Name\r\n',
                  ], { type: 'text/csv;charset=utf-8' }))
                  const link = document.createElement('a')
                  link.href = url
                  link.download = 'outside-hackathon-attendance-template.csv'
                  link.click()
                  URL.revokeObjectURL(url)
                }}
              >
                <FileSpreadsheet /> Download template
              </Button>
            </div>
            <Input
              ref={externalFileInput}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              aria-label="Upload outside-college attendee Excel or CSV file"
              disabled={isBeforeEvent || students === null || uploading || lookingUp || saving}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void importExternalSpreadsheet(file)
              }}
            />
            {uploading && <p className="text-xs text-muted-foreground">Reading spreadsheet…</p>}
            {externalImportSummary && (
              <div className="rounded-md bg-muted/50 p-3 text-xs">
                <p>
                  {externalImportSummary.added} attendees staged for review. Exact duplicates skipped: {externalImportSummary.duplicatesSkipped}.
                </p>
                {externalImportSummary.invalidRows.length > 0 && (
                  <div className="mt-2 text-destructive">
                    <p>{externalImportSummary.invalidRows.length} rows skipped because required fields were missing:</p>
                    <ul className="mt-1 list-inside list-disc">
                      {externalImportSummary.invalidRows.slice(0, 10).map((row) => <li key={row}>{row}</li>)}
                    </ul>
                    {externalImportSummary.invalidRows.length > 10 && (
                      <p className="mt-1">And {externalImportSummary.invalidRows.length - 10} more skipped rows.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={externalForm.fullName} onChange={(event) => setExternalForm((current) => ({ ...current, fullName: event.target.value }))} maxLength={200} placeholder="Full name (required)" aria-label="Outside-college attendee name" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving} />
            <Input value={externalForm.collegeName} onChange={(event) => setExternalForm((current) => ({ ...current, collegeName: event.target.value }))} maxLength={300} placeholder="College or institution (required)" aria-label="Outside-college attendee college" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving} />
            <Input value={externalForm.department} onChange={(event) => setExternalForm((current) => ({ ...current, department: event.target.value }))} maxLength={200} placeholder="Department/course (optional)" aria-label="Outside-college attendee department" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving} />
            <Input value={externalForm.year} onChange={(event) => setExternalForm((current) => ({ ...current, year: event.target.value }))} maxLength={50} placeholder="Year of study (optional)" aria-label="Outside-college attendee year" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving} />
            <Input value={externalForm.teamName} onChange={(event) => setExternalForm((current) => ({ ...current, teamName: event.target.value }))} maxLength={200} placeholder="Team name (optional)" aria-label="Outside-college attendee team" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving} />
            <Button type="button" variant="outline" disabled={isBeforeEvent || students === null || lookingUp || uploading || saving || !externalForm.fullName.trim() || !externalForm.collegeName.trim()} onClick={addExternalAttendee}>
              <Plus /> Add outside attendee
            </Button>
          </div>
          {externalAttendees.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {externalAttendees.map((attendee) => (
                <li key={attendee.key} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <span>
                    <strong>{attendee.fullName}</strong> · {attendee.collegeName}
                    {attendee.department && ` · ${attendee.department}`}
                    {attendee.year && ` · ${attendee.year}`}
                    {attendee.teamName && ` · Team ${attendee.teamName}`}
                  </span>
                  <Button type="button" variant="ghost" size="sm" disabled={saving || uploading || lookingUp || isBeforeEvent} onClick={() => setExternalAttendees((current) => current.filter((entry) => entry.key !== attendee.key))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <div className="flex justify-end rounded-lg border bg-card p-4">
        <Button type="button" disabled={isBeforeEvent || saving || students === null || uploading || lookingUp} onClick={() => void saveAttendance()}>
          <Save /> {saving ? 'Saving…' : 'Save attendance'}
        </Button>
      </div>
    </div>
  )
}
