'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FileSpreadsheet, Save } from 'lucide-react'
import Papa from 'papaparse'
import readXlsxFile from 'read-excel-file/browser'
import { toast } from 'sonner'

import { extractRollNumbers } from '@/lib/hackathon-attendance-import'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type RosterStudent = {
  id: number
  name: string
  rollNumber: string
  branch: string
  section: string | null
  attended: boolean
}

type AttendanceLookupResult = {
  students?: RosterStudent[]
  unknownRollNumbers?: string[]
  error?: string
  detail?: string
}

type ImportSummary = {
  matched: number
  added: number
  unknownRollNumbers: string[]
  duplicateRollNumbers: string[]
}

const maxImportSizeBytes = 5 * 1024 * 1024

function mergeStudents(current: RosterStudent[], incoming: RosterStudent[]) {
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

export function EventAttendanceRoster({
  endpoint,
  attendedCount,
}: {
  endpoint: string
  attendedCount: number
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [students, setStudents] = useState<RosterStudent[] | null>(null)
  const [rollNumber, setRollNumber] = useState('')
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [currentAttendedCount, setCurrentAttendedCount] = useState(attendedCount)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void fetch(endpoint, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json() as { students?: RosterStudent[]; error?: string; detail?: string }
        if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to load saved participation.')
        if (!Array.isArray(result.students)) throw new Error('The saved participant list response is invalid.')
        return result.students
      })
      .then((loadedStudents) => {
        if (!active) return
        setStudents(loadedStudents)
        setCurrentAttendedCount(loadedStudents.length)
      })
      .catch((cause: unknown) => {
        if (!active) return
        const message = cause instanceof Error ? cause.message : 'Unable to load saved participation.'
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [endpoint])

  async function lookupRollNumbers(rollNumbers: string[]) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rollNumbers }),
    })
    const result = await response.json() as AttendanceLookupResult
    if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to look up roll numbers.')
    if (!Array.isArray(result.students) || !Array.isArray(result.unknownRollNumbers)) {
      throw new Error('The roll number lookup response is invalid.')
    }
    return {
      students: result.students,
      unknownRollNumbers: result.unknownRollNumbers,
    }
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
    if (!value || students === null) return
    setLookingUp(true)
    setError('')
    setImportSummary(null)
    try {
      const result = await lookupRollNumbers([value])
      const student = result.students[0]
      if (!student) {
        const message = `No active college student was found with roll number "${value}".`
        setError(message)
        toast.error(message)
        return
      }
      if (students.some((saved) => saved.id === student.id)) {
        toast.info(`${student.rollNumber} is already recorded as a participant.`)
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
      const matches = result.students
      const existingIds = new Set((students ?? []).map((student) => student.id))
      const added = matches.filter((student) => !existingIds.has(student.id)).length
      setStudents((current) => mergeStudents(current ?? [], matches))
      setImportSummary({
        matched: matches.length,
        added,
        unknownRollNumbers: result.unknownRollNumbers,
        duplicateRollNumbers,
      })
      toast.success(`${added} matched student${added === 1 ? '' : 's'} ready for review. Save participation to confirm.`)
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to read the spreadsheet.'
      setError(message)
      toast.error(message)
    } finally {
      setUploading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob(['Roll Number\r\n'], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'event-participation-template.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  async function saveAttendance() {
    if (students === null) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ studentIds: students.map((student) => student.id) }),
      })
      const result = await response.json() as { attendedCount?: number; error?: string; detail?: string }
      if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Unable to save participation.')
      setStudents((current) => current?.map((student) => ({ ...student, attended: true })) ?? null)
      const savedCount = result.attendedCount ?? students.length
      setCurrentAttendedCount(savedCount)
      setImportSummary(null)
      toast.success(`Participation saved for ${savedCount} college students.`)
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : 'Unable to save participation.'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const busy = saving || lookingUp || uploading

  return (
    <div className="flex flex-col gap-3 text-sm">
      <h2 className="font-semibold">
        Participation · {currentAttendedCount} participants
      </h2>
      {loading && <p className="text-xs text-muted-foreground">Loading saved participants…</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      {students && (
        <div className="flex flex-col gap-3">
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { void findStudent(event) }}>
            <Input
              value={rollNumber}
              onChange={(event) => setRollNumber(event.target.value)}
              maxLength={30}
              placeholder="Student roll number"
              aria-label="Student roll number"
              disabled={busy}
            />
            <Button type="submit" disabled={busy || !rollNumber.trim()}>
              {lookingUp ? 'Looking up…' : 'Find and add'}
            </Button>
          </form>

          <div className="flex flex-col gap-3 rounded-lg border border-dashed p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">Upload spreadsheet</h3>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                <FileSpreadsheet /> Download template
              </Button>
            </div>
            <Input
              ref={fileInput}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              aria-label="Upload student participation Excel or CSV file"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void importSpreadsheet(file)
              }}
            />
            {uploading && <p className="text-xs text-muted-foreground">Looking up students…</p>}
          </div>

          {importSummary && (
            <div className="rounded-md bg-muted/50 p-3 text-xs">
              <p>{importSummary.matched} matched · {importSummary.added} added</p>
              {importSummary.duplicateRollNumbers.length > 0 && (
                <p className="mt-2 text-muted-foreground">
                  Duplicate roll numbers skipped: {importSummary.duplicateRollNumbers.join(', ')}
                </p>
              )}
              {importSummary.unknownRollNumbers.length > 0 && (
                <p className="mt-2 text-destructive">
                  Not found and skipped: {importSummary.unknownRollNumbers.join(', ')}
                </p>
              )}
            </div>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="font-medium">Students</h3>
            {students.length ? (
              <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
                {students.map((student) => (
                  <li key={student.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                    <span>
                      <span className="block font-medium">{student.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {student.rollNumber} · {student.branch}{student.section ? ` · ${student.section}` : ''}
                      </span>
                    </span>
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
                      setStudents((current) => current?.filter((entry) => entry.id !== student.id) ?? null)
                    }}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-md border p-3 text-xs text-muted-foreground">No participants yet.</p>
            )}
          </section>

          <div className="flex justify-end border-t pt-3">
            <Button size="sm" disabled={busy} onClick={() => void saveAttendance()}>
              <Save /> {saving ? 'Saving…' : 'Save participation'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
