import { PGlite } from '@electric-sql/pglite'
import { Pool } from 'pg'
import { logLine } from '../system/log.ts'

export type SqlRow = Readonly<Record<string, unknown>>
export type SqlResult = Readonly<{ rows: readonly SqlRow[] }>
export type Sql = Readonly<{
  query: (text: string, params?: readonly unknown[]) => Promise<SqlResult>
  transaction: <T>(work: (tx: Sql) => Promise<T>) => Promise<T>
  exec: (text: string) => Promise<void>
  close: () => Promise<void>
}>

function wrapPoolClient(
  client: Readonly<{ query: (text: string, params?: readonly unknown[]) => Promise<SqlResult> }>,
): Sql {
  const query = (text: string, params: readonly unknown[] = []) => client.query(text, params)
  return {
    query,
    exec: async (text: string) => {
      await client.query(text, [])
    },
    transaction: async (work) => work(wrapPoolClient(client)),
    close: async () => undefined,
  }
}

export function postgresSql(connectionString: string): Sql {
  const pool = new Pool({ connectionString, max: 8 })
  // The pool replaces a client the database dropped. Unheard, this event would end the process.
  pool.on('error', (error) => {
    process.stderr.write(`${logLine('warn', { event: 'database_idle', reason: error.name })}\n`)
  })
  return {
    query: (text, params = []) => pool.query(text, [...params]),
    exec: async (text) => {
      await pool.query(text)
    },
    transaction: async (work) => {
      const client = await pool.connect()
      let broken: Error | undefined
      try {
        await client.query('BEGIN')
        const value = await work(wrapPoolClient(client))
        await client.query('COMMIT')
        return value
      } catch (error) {
        // A failed rollback discards the client and must not hide the first error.
        await client.query('ROLLBACK').catch((reason: Error) => {
          broken = reason
        })
        throw error
      } finally {
        client.release(broken)
      }
    },
    close: () => pool.end(),
  }
}

type PgliteScope = Readonly<{
  query: (text: string, params?: unknown[]) => Promise<SqlResult>
  exec: (text: string) => Promise<unknown>
}>

// PGlite serialises every statement on one connection, so work inside a transaction must run on
// the transaction handle. Reaching back to the database handle deadlocks against the open scope.
function wrapPgliteScope(scope: PgliteScope): Sql {
  const nested: Sql = {
    query: async (text, params = []) => scope.query(text, [...params]),
    exec: async (text) => {
      await scope.exec(text)
    },
    transaction: async (work) => work(nested),
    close: async () => undefined,
  }
  return nested
}

export function memorySql(): Sql {
  const database = new PGlite()
  return {
    query: async (text, params = []) => database.query(text, [...params]),
    exec: async (text) => {
      await database.exec(text)
    },
    transaction: async (work) => {
      const value = await database.transaction(async (tx) => work(wrapPgliteScope(tx)))
      return value as Awaited<ReturnType<typeof work>>
    },
    close: () => database.close(),
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string }).code === '23505'
}
