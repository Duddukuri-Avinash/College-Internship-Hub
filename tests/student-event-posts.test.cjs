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
  studentEventPostSchema,
  areStudentEventBranchesAllowed,
  detectStudentEventPosterMimeType,
  normalizeRegistrationUrl,
} = require('../lib/student-event-posts.ts')

test('student event post validates shape and supports configured branches only', () => {
  const valid = {
    type: 'contest',
    title: 'Data Dazzle',
    branchCodes: ['CSE', 'ECE'],
    otherCollegesCanParticipate: false,
    registrationUrl: null,
  }
  assert.equal(studentEventPostSchema.safeParse(valid).success, true)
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
