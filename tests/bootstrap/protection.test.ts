import assert from 'node:assert/strict'
import test from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import { Pool } from 'pg'
import { postgresSql } from '../../src/adapters/store/sql.ts'
import { createApp } from '../../src/bootstrap/app.ts'
import { readConfig } from '../../src/bootstrap/config.ts'
import type { Subscriber } from '../../src/bootstrap/container.ts'
import { createThrottle } from '../../src/bootstrap/http.ts'
import { createHarness } from '../support/harness.ts'

test('The published development key never opens a server that can move money', async (t) => {
  const secret = Keypair.random().secret()
  const exposed = [
    readConfig({ PACTPAY_NETWORK: 'PUBLIC' }),
    readConfig({ PACTPAY_CHANNEL_SECRET: secret }),
    readConfig({ PACTPAY_CHANNEL_SECRET: secret, PACTPAY_MERCHANT_KEY: '' }),
    readConfig({ PACTPAY_CHANNEL_SECRET: secret, PACTPAY_MERCHANT_KEY: 'pactpay-dev-merchant' }),
  ]
  for (const { merchantKey } of exposed) assert.equal(merchantKey, undefined)
  assert.equal(readConfig({}).merchantKey, 'pactpay-dev-merchant')
  const own = readConfig({ PACTPAY_CHANNEL_SECRET: secret, PACTPAY_MERCHANT_KEY: 'own-key' })
  assert.equal(own.merchantKey, 'own-key')

  const harness = await createHarness()
  const { app } = createApp({
    services: harness.services,
    config: readConfig({ PACTPAY_NETWORK: 'PUBLIC' }),
    sql: harness.sql,
    subscribe: () => () => undefined,
  })
  t.after(async () => {
    await app.close()
    await harness.close()
  })
  for (const payload of [{}, { key: '' }, { key: 'pactpay-dev-merchant' }]) {
    const refused = await app.inject({ method: 'POST', url: '/v1/merchant/session', payload })
    assert.equal(refused.statusCode, 401)
  }
})

test('A client that slows down is served again', () => {
  let now = 0
  const throttle = createThrottle(2, 1000, () => now)
  const answers = Array.from({ length: 12 }, () => {
    now += 300
    return throttle.allow('steady')
  })
  assert.ok(answers.slice(4).includes(true))
})

test('A dropped idle connection does not stop the server', async (t) => {
  const pools: Pool[] = []
  const releases: unknown[] = []
  t.mock.method(Pool.prototype, 'connect', async function connect(this: Pool) {
    pools.push(this)
    return {
      query: async (text: string) => {
        if (text === 'ROLLBACK') throw new Error('connection is gone')
        return { rows: [] }
      },
      release: (reason: unknown) => releases.push(reason),
    }
  })
  t.mock.method(process.stderr, 'write', () => true)
  const sql = postgresSql('postgres://unused')
  const failed = sql.transaction(async () => {
    throw new Error('first cause')
  })
  await assert.rejects(failed, /first cause/)
  assert.ok(releases[0] instanceof Error)
  assert.doesNotThrow(() => pools[0]?.emit('error', new Error('idle client'), undefined))
  await sql.close()
})

test('A failed read during a live update closes that stream only', async (t) => {
  const harness = await createHarness()
  const listeners = new Set<Subscriber>()
  let broken = false
  const { store } = harness.services
  const { app, sessions } = createApp({
    services: {
      ...harness.services,
      store: {
        ...store,
        readSnapshot: async (orderId) => {
          if (broken) throw new Error('connection is gone')
          return store.readSnapshot(orderId)
        },
      },
    },
    config: readConfig({}),
    sql: harness.sql,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
  t.after(async () => {
    await app.close()
    await harness.close()
  })
  t.mock.method(process.stderr, 'write', () => true)
  const { createBooking } = await import('../support/booking.ts')
  const { orderId } = await createBooking(harness, 'STREAM')
  const origin = await app.listen({ port: 0, host: '127.0.0.1' })
  const token = sessions.open({ role: 'merchant', merchantId: harness.merchantId, open: false })
  const stream = await fetch(`${origin}/v1/orders/${orderId}/events`, {
    headers: { cookie: `pp_session=${token}` },
    signal: AbortSignal.timeout(5000),
  })
  broken = true
  for (const listener of listeners) listener(orderId, 2)
  assert.match(await stream.text(), /order\.updated/)
  broken = false
  assert.equal((await fetch(`${origin}/v1/health`)).status, 200)
})
