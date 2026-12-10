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
  DEFAULT_STUDENT_ACTIVITIES,
  detectStudentActivityPosterMimeType,
  studentActivityPostSchema,
} = require('../lib/student-activities.ts')

test('student activity posts accept custom activities in either supported category', () => {
  const valid = {
    category: 'sports',
    activityName: 'Ultimate Frisbee',
    title: 'Weekend game',
    postType: 'casual',
    description: 'Meet new people and play.',
    startsAt: '2026-12-10T10:00:00.000Z',
    venue: 'College ground',
  }
  const customActivity = studentActivityPostSchema.safeParse(valid)
  assert.equal(customActivity.success, true)
  if (customActivity.success) assert.equal(customActivity.data.activityName, 'Ultimate Frisbee')

  assert.equal(studentActivityPostSchema.safeParse({ ...valid, category: 'cultural', activityName: 'Pottery' }).success, true)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, category: 'academic' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, postType: 'practice' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, activityName: ' ' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, startsAt: 'not-a-date' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, venue: '' }).success, false)
})

test('default activity suggestions are available without restricting custom names', () => {
  assert.deepEqual(DEFAULT_STUDENT_ACTIVITIES.sports, ['Cricket', 'Kabaddi', 'Tennis', 'Volleyball'])
  assert.deepEqual(DEFAULT_STUDENT_ACTIVITIES.cultural, ['Singing', 'Dancing'])
})

test('activity poster validation uses verified image signatures', () => {
  assert.equal(detectStudentActivityPosterMimeType(Buffer.from([0xff, 0xd8, 0xff])), 'image/jpeg')
  assert.equal(detectStudentActivityPosterMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(detectStudentActivityPosterMimeType(Buffer.from('RIFFxxxxWEBP')), 'image/webp')
  assert.equal(detectStudentActivityPosterMimeType(Buffer.from('not an image')), null)
})
