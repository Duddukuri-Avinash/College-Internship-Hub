export type ParsedRollNumbers = {
  rollNumbers: string[]
  duplicateRollNumbers: string[]
}

export type ParsedExternalAttendee = {
  fullName: string
  collegeName: string
  department: string
  year: string
  teamName: string
  rowNumber: number
}

export type ParsedExternalAttendees = {
  attendees: ParsedExternalAttendee[]
  duplicateRows: number[]
  invalidRows: string[]
}

const maxImportRows = 5000

function normalizeHeader(value: unknown) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function extractRollNumbers(rows: unknown[][]): ParsedRollNumbers {
  if (rows.length < 2) {
    throw new Error('Add roll numbers below the "Roll Number" column header.')
  }
  const headerIndex = rows[0].findIndex((cell) => ['rollnumber', 'rollno'].includes(normalizeHeader(cell)))
  if (headerIndex < 0) {
    throw new Error('The first row must contain a "Roll Number" or "Roll No" column header.')
  }

  const uploadedRollNumbers = rows.slice(1)
    .map((row) => String(row[headerIndex] ?? '').trim())
    .filter(Boolean)
  if (!uploadedRollNumbers.length) {
    throw new Error('No roll numbers were found under the roll number column.')
  }
  if (uploadedRollNumbers.length > maxImportRows) {
    throw new Error(`The spreadsheet can contain at most ${maxImportRows.toLocaleString()} roll numbers.`)
  }

  const seen = new Set<string>()
  const uniqueRollNumbers: string[] = []
  const duplicateRollNumbers: string[] = []
  uploadedRollNumbers.forEach((value) => {
    const normalized = value.toUpperCase()
    if (seen.has(normalized)) {
      if (!duplicateRollNumbers.some((duplicate) => duplicate.toUpperCase() === normalized)) {
        duplicateRollNumbers.push(value)
      }
      return
    }
    seen.add(normalized)
    uniqueRollNumbers.push(value)
  })

  return { rollNumbers: uniqueRollNumbers, duplicateRollNumbers }
}

function findHeaderIndex(headers: unknown[], aliases: string[]) {
  return headers.findIndex((value) => aliases.includes(normalizeHeader(value)))
}

function normalizeAttendeeValue(value: unknown) {
  return String(value ?? '').trim()
}

function externalAttendeeKey(attendee: Omit<ParsedExternalAttendee, 'rowNumber'>) {
  return [
    attendee.fullName,
    attendee.collegeName,
    attendee.department,
    attendee.year,
    attendee.teamName,
  ].map((value) => value.trim().toLocaleLowerCase()).join('\u001f')
}

export function getExternalAttendeeKey(attendee: Omit<ParsedExternalAttendee, 'rowNumber'>) {
  return externalAttendeeKey(attendee)
}

export function extractExternalAttendees(rows: unknown[][]): ParsedExternalAttendees {
  if (rows.length < 2) {
    throw new Error('Add outside-college attendees below the header row.')
  }

  const headers = rows[0]
  const fullNameIndex = findHeaderIndex(headers, ['fullname', 'name', 'attendeename'])
  const collegeIndex = findHeaderIndex(headers, ['collegename', 'college', 'institution', 'institutionname'])
  if (fullNameIndex < 0 || collegeIndex < 0) {
    throw new Error('The first row must include "Full Name" and "College Name" columns.')
  }

  const departmentIndex = findHeaderIndex(headers, ['department', 'departmentcourse', 'course'])
  const yearIndex = findHeaderIndex(headers, ['year', 'yearofstudy', 'studyyear'])
  const teamIndex = findHeaderIndex(headers, ['team', 'teamname'])
  const attendeeRows = rows.slice(1).map((cells, index) => ({ cells, rowNumber: index + 2 }))
    .filter(({ cells }) => cells.some((value) => normalizeAttendeeValue(value)))
  if (!attendeeRows.length) {
    throw new Error('No outside-college attendee rows were found.')
  }
  if (attendeeRows.length > maxImportRows) {
    throw new Error(`The spreadsheet can contain at most ${maxImportRows.toLocaleString()} attendee rows.`)
  }

  const attendees: ParsedExternalAttendee[] = []
  const duplicateRows: number[] = []
  const invalidRows: string[] = []
  const seen = new Set<string>()
  attendeeRows.forEach(({ cells, rowNumber }) => {
    const attendee = {
      fullName: normalizeAttendeeValue(cells[fullNameIndex]),
      collegeName: normalizeAttendeeValue(cells[collegeIndex]),
      department: departmentIndex < 0 ? '' : normalizeAttendeeValue(cells[departmentIndex]),
      year: yearIndex < 0 ? '' : normalizeAttendeeValue(cells[yearIndex]),
      teamName: teamIndex < 0 ? '' : normalizeAttendeeValue(cells[teamIndex]),
    }
    if (!attendee.fullName || !attendee.collegeName) {
      invalidRows.push(`Row ${rowNumber}: full name and college name are required.`)
      return
    }
    const key = externalAttendeeKey(attendee)
    if (seen.has(key)) {
      duplicateRows.push(rowNumber)
      return
    }
    seen.add(key)
    attendees.push({ ...attendee, rowNumber })
  })

  return { attendees, duplicateRows, invalidRows }
}
