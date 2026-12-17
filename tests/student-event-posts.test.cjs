const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  module._compile(output, filename)
}

const {
  isEventExpired,
  studentEventAttendanceSchema,
  studentAttendanceLookupSchema,
  studentEventPostSchema,
  areStudentEventBranchesAllowed,
  detectStudentEventPosterMimeType,
  normalizeRegistrationUrl,
  extractEventDateFromPosterText,
} = require('../lib/student-event-posts.ts')

test('event expiration keeps date-only events active through their event day', () => {
  const now = new Date(2026, 11, 16, 12)
  assert.equal(isEventExpired('2026-12-15', now), true)
  assert.equal(isEventExpired('2026-12-16', now), false)
  assert.equal(isEventExpired('2026-12-17', now), false)
  assert.equal(isEventExpired('invalid', now), false)
})

test('scheduled activities expire once their start time passes', () => {
  const now = new Date(2026, 11, 16, 12)
  assert.equal(isEventExpired(new Date(2026, 11, 16, 11).toISOString(), now), true)
  assert.equal(isEventExpired(new Date(2026, 11, 16, 13).toISOString(), now), false)
})

test('contest attendance accepts unique positive student IDs only', () => {
  assert.equal(studentEventAttendanceSchema.safeParse({ studentIds: [1, 2] }).success, true)
  assert.equal(studentEventAttendanceSchema.safeParse({ studentIds: [] }).success, true)
  assert.equal(studentEventAttendanceSchema.safeParse({ studentIds: [1, 1] }).success, false)
  assert.equal(studentEventAttendanceSchema.safeParse({ studentIds: [0] }).success, false)
  assert.equal(studentEventAttendanceSchema.safeParse({ studentIds: ['1'] }).success, false)
})

test('student attendance lookup accepts unique college roll numbers only', () => {
  assert.deepEqual(
    studentAttendanceLookupSchema.parse({ rollNumbers: [' 23CS001 ', '23CS002'] }),
    { rollNumbers: ['23CS001', '23CS002'] },
  )
  assert.equal(studentAttendanceLookupSchema.safeParse({ rollNumbers: [] }).success, false)
  assert.equal(studentAttendanceLookupSchema.safeParse({ rollNumbers: ['23CS001', '23cs001'] }).success, false)
  assert.equal(studentAttendanceLookupSchema.safeParse({ rollNumbers: [''] }).success, false)
  assert.equal(studentAttendanceLookupSchema.safeParse({ rollNumbers: ['x'.repeat(31)] }).success, false)
})

test('student event post validates shape and supports configured branches only', () => {
  const valid = {
    type: 'contest',
    title: 'Data Dazzle',
    eventDate: '2099-12-15',
    branchCodes: ['CSE', 'ECE'],
    otherCollegesCanParticipate: false,
    registrationUrl: null,
  }
  assert.equal(studentEventPostSchema.safeParse(valid).success, true)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, eventDate: '2000-01-01' }).success, false)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, title: ' ' }).success, false)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, type: 'workshop' }).success, false)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, branchCodes: [] }).success, false)
  const customBranch = studentEventPostSchema.safeParse({ ...valid, branchCodes: ['BIO'] })
  assert.equal(customBranch.success, true)
  assert.equal(areStudentEventBranchesAllowed(['BIO'], ['CSE', 'BIO']), true)
  assert.equal(areStudentEventBranchesAllowed(['unknown'], ['CSE', 'ECE']), false)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, branchCodes: ['CSE', 'CSE'] }).success, false)
  assert.equal(studentEventPostSchema.safeParse({ ...valid, registrationUrl: 'javascript:alert(1)' }).success, false)
})

test('contest poster date extraction accepts unambiguous date formats only', () => {
  assert.equal(extractEventDateFromPosterText('Event Date: 15 Dec 2026'), '2026-12-15')
  assert.equal(extractEventDateFromPosterText('Date: 2026-12-15'), '2026-12-15')
  assert.equal(extractEventDateFromPosterText('12/15/2026'), null)
  assert.equal(extractEventDateFromPosterText('Events: 15 Dec 2026 and 20 Dec 2026'), null)
  assert.equal(extractEventDateFromPosterText('Event date: 31 Feb 2026'), null)
})

test('poster detection validates JPEG, PNG, and WebP signatures', () => {
  assert.equal(detectStudentEventPosterMimeType(Buffer.from([0xff, 0xd8, 0xff])), 'image/jpeg')
  assert.equal(detectStudentEventPosterMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(detectStudentEventPosterMimeType(Buffer.from('RIFFxxxxWEBP')), 'image/webp')
  assert.equal(detectStudentEventPosterMimeType(Buffer.from('not an image')), null)
})

test('registration links accept only HTTP(S) URLs without embedded credentials', () => {
  assert.equal(normalizeRegistrationUrl('https://example.org/register'), 'https://example.org/register')
  assert.equal(normalizeRegistrationUrl('javascript:alert(1)'), null)
  assert.equal(normalizeRegistrationUrl('https://user:pass@example.org/register'), null)
})
