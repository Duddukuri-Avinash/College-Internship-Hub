import test from 'node:test'
import assert from 'node:assert/strict'

import { sql } from '../lib/server/db.ts'

test('SQL types resolve from the driver that owns the shared connection pool', () => {
  const previousRuntime = globalThis.internHubSqlRuntime
  const fallbackInt = sql.Int
  const runtimeDriver = {
    Int: Symbol('runtime-int'),
    VarChar: Symbol('runtime-varchar'),
  }

  globalThis.internHubSqlRuntime = { driver: runtimeDriver }

  try {
    assert.equal(sql.Int, runtimeDriver.Int)
    assert.equal(sql.VarChar, runtimeDriver.VarChar)
  } finally {
    if (previousRuntime === undefined) delete globalThis.internHubSqlRuntime
    else globalThis.internHubSqlRuntime = previousRuntime
  }

  assert.equal(sql.Int, fallbackInt)
})
