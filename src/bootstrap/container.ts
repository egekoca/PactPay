import { readFileSync } from 'node:fs'
import { createLedger } from '../adapters/stellar/ledger.ts'
import { memorySql, postgresSql, type Sql } from '../adapters/store/sql.ts'
import { createStore } from '../adapters/store/store.ts'
import { systemClock } from '../adapters/system/clock.ts'
import { systemIds } from '../adapters/system/ids.ts'
import type { Notifier, Services } from '../application/ports.ts'
import type { AppConfig } from './config.ts'

export type Subscriber = (orderId: string, version: number) => void

export type Container = Readonly<{
  services: Services
  config: AppConfig
  sql: Sql
  subscribe: (listener: Subscriber) => () => void
}>

function createNotifier(listeners: Set<Subscriber>): Notifier {
  return {
    publish: (orderId, version) => {
      for (const listener of listeners) listener(orderId, version)
    },
  }
}

export async function createContainer(config: AppConfig): Promise<Container> {
  const sql = config.databaseUrl ? postgresSql(config.databaseUrl) : memorySql()
  if (!config.databaseUrl) {
    const schema = readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8')
    await sql.exec(schema)
  }
  const listeners = new Set<Subscriber>()
  const services: Services = {
    policy: { quoteToleranceBps: config.quoteToleranceBps, quoteHoldSeconds: 120 },
    clock: systemClock,
    ids: systemIds,
    ledger: createLedger(config.stellar),
    store: createStore(sql),
    notifier: createNotifier(listeners),
  }
  return {
    services,
    config,
    sql,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
