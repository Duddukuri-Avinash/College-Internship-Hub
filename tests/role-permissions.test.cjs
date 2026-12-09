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

const { DEFAULT_ROLE_PERMISSIONS, permissionAppliesToRole } = require('../lib/role-permissions.ts')

test('student event posting is grantable to students and not other roles', () => {
  assert.equal(permissionAppliesToRole('post_events', 'student'), true)
  assert.equal(DEFAULT_ROLE_PERMISSIONS.student.post_events, true)
  assert.equal(permissionAppliesToRole('post_events', 'faculty'), false)
  assert.equal(DEFAULT_ROLE_PERMISSIONS.faculty.post_events, false)
})

test('faculty-only permissions are unavailable to students', () => {
  assert.equal(permissionAppliesToRole('verify', 'faculty'), true)
  assert.equal(permissionAppliesToRole('verify', 'student'), false)
  assert.equal(DEFAULT_ROLE_PERMISSIONS.student.verify, false)
})
