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
  activityReportReasons,
  activityReportSchema,
  moderationDecisionSchema,
} = require('../lib/student-activity-moderation.ts')

test('activity reports validate reason and require details for other reasons', () => {
  assert.equal(activityReportReasons.length, 3)
  assert.equal(activityReportReasons.includes('Spam'), false)
  assert.deepEqual(activityReportSchema.parse({ reason: 'Inappropriate content' }), { reason: 'Inappropriate content', details: '' })
  assert.equal(activityReportSchema.safeParse({ reason: 'Spam' }).success, false)
  assert.equal(activityReportSchema.safeParse({ reason: 'Other' }).success, false)
  assert.equal(activityReportSchema.safeParse({ reason: 'Other', details: '  Explain  ' }).success, true)
  assert.equal(activityReportSchema.safeParse({ reason: 'Unknown', details: 'x' }).success, false)
  assert.equal(activityReportSchema.safeParse({ reason: 'Spam', details: 'x'.repeat(1001) }).success, false)
})

test('moderation decisions require a supported decision and an explanatory note', () => {
  assert.equal(moderationDecisionSchema.safeParse({ decision: 'Removed', note: 'Violates posting rules.' }).success, true)
  assert.equal(moderationDecisionSchema.safeParse({ decision: 'Dismissed', note: 'No violation found.' }).success, true)
  assert.equal(moderationDecisionSchema.safeParse({ decision: 'Warned', note: 'This is not supported.' }).success, false)
  assert.equal(moderationDecisionSchema.safeParse({ decision: 'Removed', note: 'bad' }).success, false)
})
