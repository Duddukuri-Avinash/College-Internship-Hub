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
  assert.equal(report.issues.some((item) => item.title === 'Possible Python formatting error'), false)
  assert.ok(report.overall_score >= 0 && report.overall_score <= 100)
})

test('ignores SQL FROM clauses but detects JavaScript imports as dependencies', () => {
  const report = analyzeGithubRepository([
    {
      path: 'scripts/load.sql',
      content: 'SELECT * FROM Bronze;\nCOPY INTO sales FROM external_stage;',
    },
    {
      path: 'src/app.js',
      content: 'import React from "react";\nconst helper = require("helper-package");',
    },
  ], { SQL: 100 })

  assert.deepEqual(report.dependencies, ['helper-package', 'react'])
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

  assert.ok(report.issues.some((item) => item.title === 'Possible Python formatting error'))
  assert.ok(report.issues.some((item) => item.title === 'No automated tests found'))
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

  assert.ok(report.issues.some((item) => item.title === 'Possible unsafe database query'))
  assert.ok(report.issues.some((item) => item.title === 'Possible unsafe webpage content'))
  assert.ok(report.issues.some((item) => item.title === 'Possible password or key in code'))
  assert.ok(report.scores.testing.score > 0)
})
