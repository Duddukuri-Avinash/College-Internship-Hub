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
  studentActivityInterestsSchema,
  studentActivityPostSchema,
} = require('../lib/student-activities.ts')

test('student activity posts accept custom activities in either supported category', () => {
  const valid = {
    category: 'sports',
    activityName: 'Ultimate Frisbee',
    title: 'Weekend game',
    postType: 'casual',
    description: 'Meet new people and play.',
    startsAt: '2099-12-10T10:00:00.000Z',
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
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, startsAt: '2000-12-10T10:00:00.000Z' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, venue: '' }).success, false)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, registrationUrl: 'https://example.com/signup' }).success, true)
  assert.equal(studentActivityPostSchema.safeParse({ ...valid, registrationUrl: 'javascript:alert(1)' }).success, false)
  assert.deepEqual(
    studentActivityPostSchema.parse(valid),
    { ...valid, registrationUrl: null, shareContactPhone: false, shareContactEmail: false },
  )
})

test('activity interests support categories and custom names without case-insensitive duplicates', () => {
  assert.deepEqual(
    studentActivityInterestsSchema.parse({
      categories: ['sports', 'sports'],
      activityNames: [' Cricket ', 'cricket', 'Custom dance'],
    }),
    {
      categories: ['sports'],
      activityNames: ['Cricket', 'Custom dance'],
    },
  )
  assert.deepEqual(studentActivityInterestsSchema.parse({}), { categories: [], activityNames: [] })
  assert.equal(studentActivityInterestsSchema.safeParse({ categories: ['academic'] }).success, false)
  assert.equal(studentActivityInterestsSchema.safeParse({ activityNames: [' '] }).success, false)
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

test('activity posters are resized to the standard compressed dimensions', async () => {
  const { createCanvas, loadImage } = require('@napi-rs/canvas')
  const { normalizeStudentActivityPoster } = require('../lib/server/student-activity-images.ts')
  const canvas = createCanvas(1200, 800)
  const context = canvas.getContext('2d')
  context.fillStyle = '#316b45'
  context.fillRect(0, 0, canvas.width, canvas.height)

  const poster = await normalizeStudentActivityPoster(canvas.toBuffer('image/png'))
  const image = await loadImage(poster.data)
  assert.equal(image.width, 503)
  assert.equal(image.height, 318)
  assert.equal(poster.mimeType, 'image/webp')
  assert.equal(detectStudentActivityPosterMimeType(poster.data), 'image/webp')
})
