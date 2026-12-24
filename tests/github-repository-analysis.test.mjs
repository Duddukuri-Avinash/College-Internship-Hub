import assert from 'node:assert/strict'
import test from 'node:test'

import { analyzeGithubRepository } from '../lib/server/github-repository-analysis.ts'

test('reports a simple valid Python repository without AI or skill verification', () => {
  const report = analyzeGithubRepository([
    {
      path: 'sample.py',
      content: [
        'import pandas as pd',
        'n = 10',
        'for i in range(n):',
        '    print(i)',
      ].join('\n'),
    },
  ], { Python: 100 })

  assert.equal(report.scope.source_files, 1)
  assert.equal(report.languages[0], 'Python')
  assert.deepEqual(report.dependencies, ['pandas'])
  assert.equal(report.issues.some((item) => item.title === 'Possible Python syntax issue'), false)
  assert.ok(report.overall_score >= 0 && report.overall_score <= 100)
})

test('flags Python indentation problems and missing tests', () => {
  const report = analyzeGithubRepository([
    {
      path: 'sample.py',
      content: [
        'for i in range(10):',
        '    for j in range(10):',
        '  print(i)',
      ].join('\n'),
    },
  ], { Python: 100 })

  assert.ok(report.issues.some((item) => item.title === 'Possible Python syntax issue'))
  assert.ok(report.issues.some((item) => item.title === 'No test files found'))
})

test('flags common security patterns and detects test assertions', () => {
  const report = analyzeGithubRepository([
    {
      path: 'src/app.js',
      content: [
        'const apiKey = "secret-value-123";',
        'const query = "SELECT * FROM users WHERE id=" + userId;',
        'db.execute(query);',
        'document.body.innerHTML = userInput;',
      ].join('\n'),
    },
    {
      path: 'tests/app.test.js',
      content: [
        'test("runs", () => {',
        '  expect(app()).toBe(true);',
        '});',
      ].join('\n'),
    },
  ], { JavaScript: 100 })

  assert.ok(report.issues.some((item) => item.title === 'Potential SQL injection'))
  assert.ok(report.issues.some((item) => item.title === 'Unsafe HTML rendering'))
  assert.ok(report.issues.some((item) => item.title === 'Hardcoded secret'))
  assert.ok(report.scores.testing.score > 0)
})
