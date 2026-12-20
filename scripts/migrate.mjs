import { readFileSync } from 'node:fs'
import { postgresSql } from '../src/adapters/store/sql.ts'

const url = process.env.PACTPAY_DATABASE_URL ?? process.env.POSTGRES_URL
if (!url) throw new Error('set PACTPAY_DATABASE_URL or POSTGRES_URL')

const sql = postgresSql(url)
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
try {
  const existing = await sql.query(
    "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public'",
  )
  const tables = Number(existing.rows[0]?.tables ?? 0)
  if (tables > 0 && !process.argv.includes('--force')) {
    console.log(`schema already has ${tables} tables, nothing to do. Pass --force to recreate.`)
  } else {
    if (process.argv.includes('--force')) {
      await sql.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
      console.log('dropped the existing schema')
    }
    await sql.exec(schema)
    console.log('schema applied')
  }
  const check = await sql.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name",
  )
  console.log('tables:', check.rows.map((row) => row.table_name).join(', '))
} finally {
  await sql.close()
}
