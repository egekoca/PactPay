import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { TransactionBuilder } from '@stellar/stellar-sdk'
import { orderChannel } from '../../src/adapters/stellar/channels.ts'
import { assemble } from '../../src/adapters/stellar/signatures.ts'
import { openAttempt } from '../../src/application/attempt.ts'
import { publishStep } from '../../src/application/publish.ts'
import { createApp } from '../../src/bootstrap/app.ts'
import { type AppConfig, readConfig } from '../../src/bootstrap/config.ts'
import { createHarness, type Harness } from '../support/harness.ts'

type Reply = Readonly<{ status: number; body: Record<string, unknown>; cookie: string }>

async function start(t: TestContext, change: Partial<AppConfig> = {}) {
  const harness = await createHarness()
  const config = {
    ...readConfig({ PACTPAY_MERCHANT_KEY: 'house-key', PACTPAY_SESSION_SECRET: 'test-secret' }),
    stellar: harness.network.config,
    merchantId: harness.merchantId,
    signingEnabled: true,
    ...change,
  }
  const { app } = createApp(
    { services: harness.services, config, sql: harness.sql, subscribe: () => () => undefined },
    harness.network.nowSeconds,
  )
  t.after(async () => {
    await app.close()
    await harness.close()
  })
  const send = async (
    method: 'GET' | 'POST',
    url: string,
    body?: object,
    headers: Record<string, string> = {},
  ): Promise<Reply> => {
    const response = await app.inject({ method, url, headers, ...(body ? { payload: body } : {}) })
    return {
      status: response.statusCode,
      body: response.json(),
      cookie: String(response.headers['set-cookie'] ?? '').split(';')[0] ?? '',
    }
  }
  return { harness, send }
}

const orderBody = (harness: Harness, bookingRef: string) => ({
  bookingRef,
  destination: harness.terms.destination,
  targetAsset: harness.terms.targetAsset,
  targetTotalAmount: '300',
  participants: ['ege', 'emir', 'deniz'].map((id) => ({ id, displayName: id })),
  plans: harness.terms.plans,
  primaryHoldSeconds: 600,
  backupHoldSeconds: 600,
})

test('Any Testnet visitor can act as a merchant without reaching another merchant', async (t) => {
  const { harness, send } = await start(t)
  const first = { cookie: (await send('POST', '/v1/merchant/test-session', {})).cookie }
  const second = { cookie: (await send('POST', '/v1/merchant/test-session', {})).cookie }
  const created = await send('POST', '/v1/orders', orderBody(harness, 'SAME-REF'), first)
  assert.equal(created.status, 201)
  assert.equal(
    (await send('POST', '/v1/orders', orderBody(harness, 'SAME-REF'), second)).status,
    201,
  )
  const orderId = String(created.body.orderId)
  assert.equal(created.body.channel, orderChannel(orderId, harness.network.config))

  assert.equal((await send('GET', `/v1/orders/${orderId}`, undefined, first)).status, 200)
  for (const path of ['', '/receipt', '/events'])
    assert.equal((await send('GET', `/v1/orders/${orderId}${path}`, undefined, second)).status, 403)
  for (const path of ['attempts', 'release', 'reconcile', 'refunds']) {
    const body = path === 'release' ? { variant: 'A' } : {}
    const refused = await send('POST', `/v1/orders/${orderId}/${path}`, body, second)
    // Without an attempt there is nothing to release, whoever asks.
    assert.equal(refused.status, path === 'release' ? 404 : 403, path)
  }
})

test('Open merchant sessions do not exist outside a signing Testnet server', async (t) => {
  const { harness, send } = await start(t, { signingEnabled: false })
  assert.equal((await send('POST', '/v1/merchant/test-session', {})).status, 403)
  const mainnet = await start(t, { stellar: { ...harness.network.config, network: 'PUBLIC' } })
  assert.equal((await mainnet.send('POST', '/v1/merchant/test-session', {})).status, 403)
})

test('Open sessions are limited for each address', async (t) => {
  const { send } = await start(t)
  const statuses = []
  for (let index = 0; index < 21; index += 1)
    statuses.push((await send('POST', '/v1/merchant/test-session', {})).status)
  assert.equal(statuses.filter((status) => status === 201).length, 20)
  assert.equal(statuses.at(-1), 429)
})

test('One browser can hold separate seats and a seat never borrows another role', async (t) => {
  const { harness, send } = await start(t)
  const seat = (name: string, cookie = '') => ({ 'x-pactpay-seat': name, cookie })
  const merchant = await send('POST', '/v1/merchant/test-session', {}, seat('merchant'))
  assert.match(merchant.cookie, /^pp_session_merchant=/)
  const created = await send(
    'POST',
    '/v1/orders',
    orderBody(harness, 'SEATS'),
    seat('merchant', merchant.cookie),
  )
  const [invite] = created.body.invites as { participantId: string; code: string }[]
  assert.ok(invite)
  const guest = await send('POST', '/v1/invites/redeem', { code: invite.code }, seat('ege'))
  const jar = `${merchant.cookie}; ${guest.cookie}`
  const path = `/v1/orders/${String(created.body.orderId)}`
  assert.equal(
    (await send('GET', path, undefined, seat('ege', jar))).body.viewerRole,
    'participant',
  )
  assert.equal(
    (await send('GET', path, undefined, seat('merchant', jar))).body.viewerRole,
    'merchant',
  )
  assert.equal((await send('POST', `${path}/attempts`, {}, seat('ege', jar))).status, 403)
  assert.equal((await send('GET', path, undefined, seat('emir', jar))).status, 403)
  // An event stream cannot send headers, so it may name its seat in the address instead.
  const named = await send('GET', `${path}?seat=ege`, undefined, { cookie: jar })
  assert.equal(named.body.viewerRole, 'participant')
})

async function openBooking(
  { harness, send }: Awaited<ReturnType<typeof start>>,
  bookingRef: string,
) {
  const session = { cookie: (await send('POST', '/v1/merchant/test-session', {})).cookie }
  const created = await send('POST', '/v1/orders', orderBody(harness, bookingRef), session)
  const path = `/v1/orders/${String(created.body.orderId)}`
  const guests: Record<string, string> = {}
  for (const invite of created.body.invites as { participantId: string; code: string }[]) {
    const { cookie } = await send('POST', '/v1/invites/redeem', { code: invite.code })
    guests[invite.participantId] = cookie
    const address = harness.wallets[invite.participantId]?.publicKey()
    await send('POST', `${path}/participants`, { address }, { cookie })
  }
  const attempt = await send('POST', `${path}/attempts`, {}, session)
  assert.equal(attempt.status, 201)
  return { id: String(created.body.orderId), path, session, guests }
}

test('Parallel visitors use separate channels and each release publishes its own order', async (t) => {
  const app = await start(t)
  const left = await openBooking(app, 'LEFT')
  const right = await openBooking(app, 'RIGHT')
  const store = app.harness.services.store
  const [leftOrder, rightOrder] = [
    await store.readSnapshot(left.id),
    await store.readSnapshot(right.id),
  ]
  assert.notEqual(leftOrder?.attempt?.channel, rightOrder?.attempt?.channel)
  assert.ok(leftOrder?.attempt)
  const job = { attemptId: leftOrder.attempt.id, orderId: left.id, variant: 'A' as const }
  await store.releaseForPublish(job.attemptId, leftOrder.order.version, { ...job, dedupeKey: 'l' })
  assert.equal(await publishStep(app.harness.services, right.id), undefined)

  for (const guest of ['ege', 'emir', 'deniz']) {
    const cookie = { cookie: String(right.guests[guest]) }
    const plan = await app.send('GET', `${right.path}/plans/A`, undefined, cookie)
    const signedXdr = app.harness.signAs(guest, String(plan.body.unsignedXdr))
    const body = { participantId: guest, variant: 'A', signedXdr }
    await app.send('POST', `/v1/plans/${String(plan.body.bodyHash)}/approvals`, body, cookie)
  }
  const released = await app.send('POST', `${right.path}/release`, { variant: 'A' }, right.session)
  assert.equal(released.body.stage, 'SETTLED')
  assert.equal((await store.readSnapshot(left.id))?.attempt?.stage, 'SIGNING')
})

test('A channel signature is bound to its own order', async (t) => {
  const app = await start(t)
  const { id } = await openBooking(app, 'BOUND')
  const plan = (await app.harness.services.store.readSnapshot(id))?.plans[0]
  assert.ok(plan)
  const { config } = app.harness.network
  const signed = TransactionBuilder.fromXDR(
    assemble(plan.unsignedXdr, [], id, config),
    config.networkPassphrase,
  )
  assert.equal(signed.signatures.length, 1)
  assert.throws(() => assemble(plan.unsignedXdr, [], 'another-order', config), /UNKNOWN_CHANNEL/)
})

test('An abandoned booking frees its channel only after both windows close', async (t) => {
  const app = await start(t)
  const { id, path, session } = await openBooking(app, 'ABANDONED')
  const { services, network } = app.harness
  const windows = (await services.store.readSnapshot(id))?.attempt?.windows
  assert.ok(windows)
  network.advanceTo(windows.backupEndSeconds)
  assert.equal((await app.send('POST', `${path}/attempts`, {}, session)).status, 409)
  network.advanceTo(windows.backupEndSeconds + 1)
  assert.equal((await app.send('POST', `${path}/attempts`, {}, session)).status, 201)
  assert.equal((await services.store.readSnapshot(id))?.attempt?.revision, 2)
})

test('An unknown outcome keeps its channel after every window closes', async (t) => {
  const app = await start(t)
  const { id, session } = await openBooking(app, 'UNKNOWN')
  const { services, network } = app.harness
  const snapshot = await services.store.readSnapshot(id)
  assert.ok(snapshot?.attempt && session)
  const { attempt, order } = snapshot
  const job = { attemptId: attempt.id, orderId: id, variant: 'A' as const, dedupeKey: 'u' }
  await services.store.releaseForPublish(attempt.id, order.version, job)
  network.dropSubmissions(true)
  assert.equal((await publishStep(services, id))?.stage, 'UNKNOWN')
  network.advanceTo(attempt.windows.backupEndSeconds + 1000)
  const retry = await openAttempt(services, {
    orderId: id,
    merchantId: order.merchantId,
    isolatedChannel: true,
  })
  assert.equal(retry.ok, false)
  assert.equal((await services.store.readSnapshot(id))?.attempt?.stage, 'UNKNOWN')
})

test('An unfunded channel is reported instead of failing the request', async (t) => {
  const app = await start(t)
  const { id } = await openBooking(app, 'UNFUNDED')
  const { services, network } = app.harness
  const attempt = (await services.store.readSnapshot(id))?.attempt
  assert.ok(attempt)
  network.advanceTo(attempt.windows.backupEndSeconds + 1)
  const status = { ledgerTimeSeconds: network.nowSeconds(), ledgerFresh: true }
  const ledger = {
    ...services.ledger,
    status: async () => ({ ...status, channelSequence: undefined }),
  }
  const order = (await services.store.readSnapshot(id))?.order
  assert.ok(order)
  const refused = await openAttempt(
    { ...services, ledger },
    { orderId: id, merchantId: order.merchantId, isolatedChannel: true },
  )
  assert.deepEqual(refused, {
    ok: false,
    error: 'not_ready',
    detail: 'fee channel is not funded yet',
  })
})

test('A payer learns about a short balance before anyone signs', async (t) => {
  const app = await start(t)
  const { path, session, guests } = await openBooking(app, 'SHORT')
  const read = (cookie: string) => app.send('GET', `${path}/readiness`, undefined, { cookie })
  app.harness.network.setReadiness({ spendable: false, recipientsReady: true })
  assert.deepEqual((await read(String(guests.ege))).body, {
    plans: [
      { variant: 'A', payable: false },
      { variant: 'B', payable: false },
    ],
  })
  app.harness.network.setReadiness({ spendable: true, recipientsReady: true })
  assert.deepEqual((await read(String(guests.deniz))).body, {
    plans: [{ variant: 'A', payable: true }],
  })
  assert.equal((await read(session.cookie)).status, 403)
})

test('Opening another order keeps an open merchant in control of the first', async (t) => {
  const { harness, send } = await start(t)
  const first = { cookie: (await send('POST', '/v1/merchant/test-session', {})).cookie }
  const created = await send('POST', '/v1/orders', orderBody(harness, 'FIRST'), first)
  const again = await send('POST', '/v1/merchant/test-session', {}, first)
  assert.equal(again.status, 201)
  const renewed = { cookie: again.cookie }
  const url = `/v1/orders/${created.body.orderId}`
  assert.equal((await send('GET', url, undefined, renewed)).status, 200)
})

test('A repeated order request returns the same order with codes that still work', async (t) => {
  const { harness, send } = await start(t)
  const cookie = (await send('POST', '/v1/merchant/test-session', {})).cookie
  const headers = { cookie, 'idempotency-key': 'lost-reply-01' }
  const place = () => send('POST', '/v1/orders', orderBody(harness, 'LOST'), headers)
  const invites = (reply: Reply) => reply.body.invites as { participantId: string; code: string }[]
  const redeem = (code = '') => send('POST', '/v1/invites/redeem', { code })
  const [once, twin] = await Promise.all([place(), place()])
  const orderIds = [once, twin].flatMap(({ body }) => (body.orderId ? [body.orderId] : []))
  assert.equal(new Set(orderIds).size, 1)

  const repeat = await place()
  assert.equal(repeat.status, 201)
  assert.equal(repeat.body.orderId, orderIds[0])
  assert.equal(invites(repeat).length, 3)
  assert.equal((await redeem(invites(repeat)[0]?.code)).status, 200)
  // A seat somebody already took is never handed out again.
  assert.equal(invites(await place()).length, 2)
})

test('A session outlives both plan windows and is Secure behind HTTPS', async (t) => {
  const harness = await createHarness()
  const { app } = createApp(
    {
      services: harness.services,
      config: {
        ...readConfig({}),
        stellar: harness.network.config,
        signingEnabled: true,
        trustProxy: true,
      },
      sql: harness.sql,
      subscribe: () => () => undefined,
    },
    harness.network.nowSeconds,
  )
  t.after(async () => {
    await app.close()
    await harness.close()
  })
  const open = async (protocol: string) => {
    const reply = await app.inject({
      method: 'POST',
      url: '/v1/merchant/test-session',
      headers: { 'x-forwarded-proto': protocol },
      payload: {},
    })
    return String(reply.headers['set-cookie'])
  }
  const cookie = await open('https')
  assert.match(cookie, /; Secure/)
  assert.doesNotMatch(await open('http'), /; Secure/)
  assert.ok(Number(/Max-Age=(\d+)/.exec(cookie)?.[1]) > 2 * 86_400)
})
