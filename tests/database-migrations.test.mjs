import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadMigrations, splitSqlBatches } from '../scripts/migrate-database.mjs'

test('loads the full ordered SQL Server upgrade history', async () => {
  const migrations = await loadMigrations()

  assert.equal(migrations.length, 45)
  assert.equal(migrations[0].revision, '001')
  assert.equal(migrations.at(-1).revision, '045')
  assert.ok(migrations.every((migration) => migration.batches.every((batch) => batch.trim())))
})

test('splits SQL Server batches only on standalone GO lines', () => {
  assert.deepEqual(
    splitSqlBatches("SELECT 'GO';\nGO\nSELECT 2;\nGO 2\nSELECT 3;"),
    ["SELECT 'GO';", 'SELECT 2;', 'SELECT 3;'],
  )
})
