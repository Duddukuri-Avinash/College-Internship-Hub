import mssql, { type config as SqlConfig } from 'mssql'

type NativeSqlConfig = SqlConfig & { connectionString: string }
type DatabaseConfig =
  | { provider: 'msnodesqlv8'; config: NativeSqlConfig }
  | { provider: 'tedious'; config: SqlConfig }

declare global {
  // eslint-disable-next-line no-var
  var internHubSqlRuntime: SqlRuntime | undefined
}

type SqlRuntime = {
  driver: object
  pool?: Promise<mssql.ConnectionPool>
}

const sql = new Proxy(mssql, {
  get(target, property) {
    const driver = globalThis.internHubSqlRuntime?.driver ?? target
    return Reflect.get(driver, property, driver)
  },
})

function nativeConfig(connectionString: string, url: URL): NativeSqlConfig {
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''))

  return {
    connectionString,
    server: url.hostname || 'localhost',
    ...(database ? { database } : {}),
    connectionTimeout: 15_000,
    requestTimeout: 15_000,
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30_000,
    },
  }
}

function databaseConfig(): DatabaseConfig {
  const value = process.env.DATABASE_URL
  if (!value) throw new Error('DATABASE_URL is required.')

  let url: URL
  try {
    url = new URL(value.replace(/^mssql\+pyodbc:/i, 'mssql:'))
  } catch {
    throw new Error('DATABASE_URL must be a valid SQL Server connection URL.')
  }

  if (!['mssql:', 'sqlserver:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use the mssql+pyodbc SQL Server format.')
  }

  const connectionString = url.searchParams.get('odbc_connect')
  if (connectionString) {
    return { provider: 'msnodesqlv8', config: nativeConfig(connectionString, url) }
  }

  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''))

  if (!url.hostname || !database) {
    throw new Error('DATABASE_URL must include a SQL Server host and database name.')
  }

  const queryValue = (name: string) => {
    const entry = Array.from(url.searchParams.entries()).find(
      ([key]) => key.toLowerCase() === name.toLowerCase(),
    )
    return entry?.[1]
  }
  const enabled = (value: string | undefined, defaultValue: boolean) =>
    value === undefined ? defaultValue : ['yes', 'true', '1'].includes(value.toLowerCase())

  if (Boolean(url.username) !== Boolean(url.password)) {
    throw new Error('DATABASE_URL must include both a SQL Server username and password.')
  }

  if (url.username && url.password) {
    if (enabled(queryValue('trusted_connection'), false)) {
      throw new Error('DATABASE_URL cannot combine SQL credentials with trusted_connection.')
    }

    const instanceName = queryValue('instanceName')
    return {
      provider: 'tedious',
      config: {
        server: url.hostname,
        ...(url.port ? { port: Number(url.port) } : {}),
        database,
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        connectionTimeout: 15_000,
        requestTimeout: 15_000,
        pool: {
          max: 10,
          min: 0,
          idleTimeoutMillis: 30_000,
        },
        options: {
          encrypt: enabled(queryValue('encrypt'), true),
          trustServerCertificate: enabled(queryValue('trustservercertificate'), false),
          ...(instanceName ? { instanceName } : {}),
        },
      },
    }
  }

  const odbcValue = (value: string) => `{${value.replace(/}/g, '}}')}}`
  const trustedConnection = enabled(
    queryValue('trusted_connection'),
    true,
  )
  if (!trustedConnection) {
    throw new Error('DATABASE_URL must include SQL credentials unless trusted_connection is enabled.')
  }
  const driver = queryValue('driver') ?? 'ODBC Driver 18 for SQL Server'
  const server = `${url.hostname}${url.port ? `,${url.port}` : ''}`
  const parts = [
    `Driver=${odbcValue(driver)}`,
    `Server=${odbcValue(server)}`,
    `Database=${odbcValue(database)}`,
    trustedConnection ? 'Trusted_Connection=yes' : '',
    url.username && !trustedConnection ? `UID=${odbcValue(decodeURIComponent(url.username))}` : '',
    url.password && !trustedConnection ? `PWD=${odbcValue(decodeURIComponent(url.password))}` : '',
    `Encrypt=${enabled(queryValue('encrypt'), true) ? 'yes' : 'no'}`,
    `TrustServerCertificate=${enabled(queryValue('trustservercertificate'), false) ? 'yes' : 'no'}`,
  ].filter(Boolean)

  return { provider: 'msnodesqlv8', config: nativeConfig(parts.join(';'), url) }
}

async function connectPool(runtime: SqlRuntime): Promise<mssql.ConnectionPool> {
  const { provider, config } = databaseConfig()
  const driver = provider === 'msnodesqlv8' ? await import('mssql/msnodesqlv8') : mssql
  runtime.driver = driver
  return new driver.ConnectionPool(config).connect()
}

export function getPool(): Promise<mssql.ConnectionPool> {
  let runtime = globalThis.internHubSqlRuntime
  if (!runtime) {
    runtime = { driver: mssql }
    globalThis.internHubSqlRuntime = runtime
  }

  if (!runtime.pool) {
    runtime.pool = connectPool(runtime)
      .catch((error: unknown) => {
        if (globalThis.internHubSqlRuntime === runtime) {
          runtime.pool = undefined
          runtime.driver = mssql
        }
        throw error
      })
  }

  const pool = runtime.pool
  if (!pool) throw new Error('SQL Server connection pool initialization failed.')
  return pool
}

export { sql }
