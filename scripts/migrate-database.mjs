import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDirectory = join(projectRoot, 'db', 'migrations')
const migrationLockName = 'internhub-schema-migrations'

export function splitSqlBatches(script) {
  return script
    .split(/^[ \t]*GO(?:[ \t]+\d+)?[ \t]*$/gim)
    .map((batch) => batch
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .trim())
    .filter(Boolean)
}

export async function loadMigrations(directory = migrationsDirectory) {
  const entries = await readdir(directory)
  const sqlFiles = entries.filter((entry) => entry.endsWith('.sql')).sort()
  if (sqlFiles.some((file) => !/^\d{3}_[a-z0-9_]+\.sql$/.test(file))) {
    throw new Error('Database migration filenames must use NNN_description.sql.')
  }

  const migrations = []
  for (const file of sqlFiles) {
    const revision = file.slice(0, 3)
    const expected = String(migrations.length + 1).padStart(3, '0')
    if (revision !== expected) {
      throw new Error(`Database migration history is incomplete: expected ${expected}, found ${revision}.`)
    }

    const script = await readFile(join(directory, file), 'utf8')
    if (/\b(?:INSERT\s+INTO|UPDATE)\s+(?:dbo\.)?alembic_version\b/i.test(script)) {
      throw new Error(`Migration ${revision} must not modify the migration ledger directly.`)
    }
    migrations.push({
      revision,
      file,
      batches: splitSqlBatches(script),
    })
  }

  if (!migrations.length) throw new Error('No database migrations were found.')
  return migrations
}

function loadEnvironment() {
  for (const filename of ['.env.local', '.env']) {
    const envFile = join(projectRoot, filename)
    if (existsSync(envFile)) process.loadEnvFile(envFile)
  }
}

function migrationRequest(transaction, sql) {
  const request = new sql.Request(transaction)
  request.timeout = 120_000
  return request
}

async function acquireMigrationLock(transaction, sql) {
  const result = await migrationRequest(transaction, sql)
    .input('resource', sql.NVarChar(255), migrationLockName)
    .query(`
      DECLARE @lock_result int;
      EXEC @lock_result = sys.sp_getapplock
        @Resource = @resource,
        @LockMode = N'Exclusive',
        @LockOwner = N'Transaction',
        @LockTimeout = 30000;
      SELECT @lock_result AS lock_result;
    `)
  const lockResult = result.recordset[0]?.lock_result
  if (typeof lockResult !== 'number' || lockResult < 0) {
    throw new Error('Could not acquire the database migration lock.')
  }
}

async function applyNextMigration(pool, migrations, targetRevision, sql) {
  const transaction = new sql.Transaction(pool)
  await transaction.begin()

  try {
    await acquireMigrationLock(transaction, sql)
    const ledgerState = await migrationRequest(transaction, sql).query(`
      SELECT CASE
        WHEN OBJECT_ID(N'dbo.alembic_version', N'U') IS NULL THEN 0
        ELSE 1
      END AS ledger_exists;
    `)
    const ledgerExists = ledgerState.recordset[0]?.ledger_exists === 1
    const versions = ledgerExists
      ? await migrationRequest(transaction, sql).query('SELECT version_num FROM dbo.alembic_version;')
      : { recordset: [] }
    if (versions.recordset.length > 1) {
      throw new Error('The database has multiple migration revisions; manual reconciliation is required.')
    }

    const currentRevision = versions.recordset[0]?.version_num ?? null
    const currentIndex = currentRevision === null
      ? -1
      : migrations.findIndex((migration) => migration.revision === currentRevision)
    if (currentRevision !== null && currentIndex < 0) {
      throw new Error(`Database revision ${currentRevision} is not in the migration history.`)
    }

    const targetIndex = migrations.findIndex((migration) => migration.revision === targetRevision)
    if (targetIndex < 0) {
      throw new Error(`Target revision ${targetRevision} is not in the migration history.`)
    }
    if (currentIndex === targetIndex) {
      await transaction.commit()
      return null
    }
    if (currentIndex > targetIndex) {
      throw new Error(
        `Database is at revision ${currentRevision}, newer than requested ${targetRevision}; this runner only applies upgrades.`,
      )
    }

    const migration = migrations[currentIndex + 1]
    if (!migration) throw new Error('The requested migration step does not exist.')

    if (!ledgerExists) {
      await migrationRequest(transaction, sql).query(`
        CREATE TABLE dbo.alembic_version (
          version_num VARCHAR(32) NOT NULL,
          CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
        );
      `)
    }

    for (const batch of migration.batches) {
      await migrationRequest(transaction, sql).query(batch)
    }

    const ledgerRequest = migrationRequest(transaction, sql)
      .input('revision', sql.VarChar(32), migration.revision)
    if (currentRevision === null) {
      await ledgerRequest.query(`
        INSERT INTO dbo.alembic_version (version_num)
        VALUES (@revision);
      `)
    } else {
      ledgerRequest.input('currentRevision', sql.VarChar(32), currentRevision)
      const result = await ledgerRequest.query(`
        UPDATE dbo.alembic_version
        SET version_num = @revision
        WHERE version_num = @currentRevision;
      `)
      const rowsAffected = result.rowsAffected.reduce((total, count) => total + count, 0)
      if (rowsAffected !== 1) {
        throw new Error(`Could not advance the database revision from ${currentRevision}.`)
      }
    }

    await transaction.commit()
    return migration
  } catch (error) {
    try {
      await transaction.rollback()
    } catch (rollbackError) {
      console.error('Database migration rollback failed:', rollbackError)
    }
    throw error
  }
}

async function runMigrations(migrations, targetRevision) {
  loadEnvironment()
  const { getPool, sql } = await import('../lib/server/db.ts')
  const pool = await getPool()

  try {
    while (true) {
      const migration = await applyNextMigration(pool, migrations, targetRevision, sql)
      if (!migration) break
      console.log(`Applied migration ${migration.revision} (${migration.file}).`)
    }
    console.log(`Database schema is at revision ${targetRevision}.`)
  } finally {
    await pool.close()
  }
}

async function main() {
  const migrations = await loadMigrations()
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--check') {
    console.log(`Validated ${migrations.length} ordered database migrations.`)
    return
  }
  let targetRevision = migrations.at(-1).revision
  if (args.length === 2 && args[0] === '--to') {
    targetRevision = args[1]
  } else if (args.length > 0) {
    throw new Error('Usage: npm run db:migrate [-- --check | --to <revision>]')
  }
  if (!migrations.some((migration) => migration.revision === targetRevision)) {
    throw new Error(`Target revision ${targetRevision} is not in the migration history.`)
  }
  await runMigrations(migrations, targetRevision)
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error('Database migration failed:', error)
    process.exitCode = 1
  })
}
