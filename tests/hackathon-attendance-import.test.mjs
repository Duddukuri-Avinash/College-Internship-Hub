import assert from 'node:assert/strict'
import test from 'node:test'

import {
  extractExternalAttendees,
  extractRollNumbers,
} from '../lib/hackathon-attendance-import.ts'

test('extracts roll numbers from the selected column and skips case-insensitive duplicates', () => {
  const result = extractRollNumbers([
    ['Name', 'Roll_Number', 'Section'],
    ['A Student', ' y24cs055 ', 'A'],
    ['Another Student', 'Y24CS055', 'B'],
    ['Third Student', 'Y24CS056', 'A'],
    ['', '', ''],
  ])

  assert.deepEqual(result, {
    rollNumbers: ['y24cs055', 'Y24CS056'],
    duplicateRollNumbers: ['Y24CS055'],
  })
})

test('accepts Roll No as the spreadsheet header', () => {
  assert.deepEqual(extractRollNumbers([
    ['Roll No'],
    ['Y24CS055'],
  ]), {
    rollNumbers: ['Y24CS055'],
    duplicateRollNumbers: [],
  })
})

test('rejects a spreadsheet without a recognized roll-number header', () => {
  assert.throws(
    () => extractRollNumbers([['Student ID'], ['Y24CS055']]),
    /Roll Number.*Roll No/,
  )
})

test('rejects spreadsheets with more than 5,000 roll-number rows', () => {
  const rows = [['Roll Number'], ...Array.from({ length: 5001 }, (_, index) => [`R${index}`])]
  assert.throws(() => extractRollNumbers(rows), /at most 5,000/)
})

test('extracts outside attendees, skips exact duplicate rows, and reports incomplete rows', () => {
  const result = extractExternalAttendees([
    ['Full Name', 'College Name', 'Department/Course', 'Year of Study', 'Team Name'],
    ['A Student', 'Example College', 'Computer Science', '2', 'Team A'],
    [' a student ', ' example college ', ' computer science ', '2', ' team a '],
    ['Missing College', '', 'Engineering', '1', 'Team B'],
    ['Another Student', 'Other College', '', '', ''],
  ])

  assert.deepEqual(result, {
    attendees: [
      {
        fullName: 'A Student',
        collegeName: 'Example College',
        department: 'Computer Science',
        year: '2',
        teamName: 'Team A',
        rowNumber: 2,
      },
      {
        fullName: 'Another Student',
        collegeName: 'Other College',
        department: '',
        year: '',
        teamName: '',
        rowNumber: 5,
      },
    ],
    duplicateRows: [3],
    invalidRows: ['Row 4: full name and college name are required.'],
  })
})

test('requires full name and college columns for outside-attendee files', () => {
  assert.throws(
    () => extractExternalAttendees([['Name'], ['A Student']]),
    /Full Name.*College Name/,
  )
})

test('rejects outside-attendee files with more than 5,000 populated rows', () => {
  const rows = [
    ['Full Name', 'College Name'],
    ...Array.from({ length: 5001 }, (_, index) => [`Student ${index}`, 'Example College']),
  ]
  assert.throws(() => extractExternalAttendees(rows), /at most 5,000/)
})
