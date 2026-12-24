import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../src/bootstrap/app.ts'
import type { AppConfig } from '../../src/bootstrap/config.ts'
import type { Container, Subscriber } from '../../src/bootstrap/container.ts'
import { createHarness, type Harness } from '../support/harness.ts'

type Client = Readonly<{
  send: (
    method: string,
    path: string,
    body?: unknown,
    extra?: Record<string, string>,
  ) => Promise<
    Readonly<{ status: number; body: Record<string, unknown>; cookie: string | undefined }>
  >
  close: () => Promise<void>
}>

function containerFor(harness: Harness): Container {
  const listeners = new Set<Subscriber>()
  const config: AppConfig = {
    stellar: harness.network.config,
    databaseUrl: undefined,
    merchantKey: 'test-key',
    merchantId: harness.merchantId,
    port: 0,
    signingEnabled: true,
    quoteToleranceBps: 300,
    sessionSecret: 'test-session-secret',
    demoOrderId: undefined,
    trustProxy: false,
  }
  const services = {
    ...harness.services,
    notifier: {
      publish: (orderId: string, version: number) => {
        for (const listener of listeners) listener(orderId, version)
      },
    },
  }
  return {
    services,
    config,
    sql: harness.sql,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

async function startClient(harness: Harness): Promise<Client> {
  const { app } = createApp(containerFor(harness), harness.network.nowSeconds)
  await app.listen({ port: 0, host: '127.0.0.1' })
  const address = app.server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    send: async (method, path, body, extra = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...extra },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const raw = await response.text()
      return {
        status: response.status,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
        cookie: response.headers.get('set-cookie')?.split(';')[0],
      }
    },
    close: () => app.close(),
  }
}

const orderBody = (harness: Harness, bookingRef: string) => ({
  bookingRef,
  destination: harness.terms.destination,
  targetAsset: harness.terms.targetAsset,
  targetTotalAmount: '300',
  participants: [
    { id: 'ege', displayName: 'Ege' },
    { id: 'emir', displayName: 'Emir' },
    { id: 'deniz', displayName: 'Deniz' },
  ],
  plans: harness.terms.plans,
  primaryHoldSeconds: 600,
  backupHoldSeconds: 600,
})

test('The API enforces roles, single use invites and idempotency', async (t) => {
  const harness = await createHarness()
  const client = await startClient(harness)
  t.after(async () => {
    await client.close()
    await harness.close()
  })

  const anonymous = await client.send('POST', '/v1/orders', orderBody(harness, 'X-1'))
  assert.equal(anonymous.status, 403)

  const badKey = await client.send('POST', '/v1/merchant/session', { key: 'wrong' })
  assert.equal(badKey.status, 401)

  const session = await client.send('POST', '/v1/merchant/session', { key: 'test-key' })
  assert.equal(session.status, 200)
  const merchant = session.cookie
  assert.ok(merchant)
  const asMerchant = { cookie: merchant }

  const created = await client.send('POST', '/v1/orders', orderBody(harness, 'X-1'), asMerchant)
  assert.equal(created.status, 201)
  const orderId = String(created.body.orderId)
  const invites = created.body.invites as { participantId: string; code: string }[]
  assert.equal(invites.length, 3)

  const key = { 'idempotency-key': 'repeat-key-0001' }
  const once = await client.send('POST', '/v1/orders', orderBody(harness, 'X-2'), {
    ...asMerchant,
    ...key,
  })
  assert.equal(once.status, 201)
  const changed = await client.send('POST', '/v1/orders', orderBody(harness, 'X-3'), {
    ...asMerchant,
    ...key,
  })
  assert.equal(changed.status, 409)
  assert.equal(changed.body.code, 'idempotency_conflict')

  const view = await client.send('GET', `/v1/orders/${orderId}`, undefined, asMerchant)
  assert.equal(view.status, 200)
  assert.equal(view.body.viewerRole, 'merchant')
  assert.equal(view.body.settledAmount, '0.0000000')

  const noReceipt = await client.send('GET', `/v1/orders/${orderId}/receipt`, undefined, asMerchant)
  assert.equal(noReceipt.status, 409)
  assert.equal(noReceipt.body.code, 'not_settled')

  const first = invites[0]
  assert.ok(first)
  const redeemed = await client.send('POST', '/v1/invites/redeem', { code: first.code })
  assert.equal(redeemed.status, 200)
  const participant = redeemed.cookie
  assert.ok(participant)

  const reused = await client.send('POST', '/v1/invites/redeem', { code: first.code })
  assert.equal(reused.status, 409)

  const wrongOrder = await client.send(
    'POST',
    `/v1/orders/${orderId}/participants`,
    { address: 'nope' },
    { cookie: participant },
  )
  assert.equal(wrongOrder.status, 422)

  const keypair = harness.wallets[first.participantId]
  assert.ok(keypair)
  const bound = await client.send(
    'POST',
    `/v1/orders/${orderId}/participants`,
    { address: keypair.publicKey() },
    { cookie: participant },
  )
  assert.equal(bound.status, 200)

  const merchantAsParticipant = await client.send(
    'POST',
    `/v1/orders/${orderId}/participants`,
    { address: keypair.publicKey() },
    asMerchant,
  )
  assert.equal(merchantAsParticipant.status, 403)
})

test('A participant only ever receives the body for a plan that holds their share', async (t) => {
  const harness = await createHarness()
  const client = await startClient(harness)
  t.after(async () => {
    await client.close()
    await harness.close()
  })
  const session = await client.send('POST', '/v1/merchant/session', { key: 'test-key' })
  const asMerchant = { cookie: String(session.cookie) }
  const created = await client.send('POST', '/v1/orders', orderBody(harness, 'Y-1'), asMerchant)
  const orderId = String(created.body.orderId)
  const invites = created.body.invites as { participantId: string; code: string }[]

  const cookies: Record<string, string> = {}
  for (const invite of invites) {
    const redeemed = await client.send('POST', '/v1/invites/redeem', { code: invite.code })
    const cookie = String(redeemed.cookie)
    cookies[invite.participantId] = cookie
    const keypair = harness.wallets[invite.participantId]
    assert.ok(keypair)
    await client.send(
      'POST',
      `/v1/orders/${orderId}/participants`,
      { address: keypair.publicKey() },
      { cookie },
    )
  }
  const attempt = await client.send('POST', `/v1/orders/${orderId}/attempts`, {}, asMerchant)
  assert.equal(attempt.status, 201)

  const ege = cookies.ege
  const deniz = cookies.deniz
  assert.ok(ege)
  assert.ok(deniz)

  const mine = await client.send('GET', `/v1/orders/${orderId}/plans/A`, undefined, { cookie: ege })
  assert.equal(mine.status, 200)
  assert.equal(mine.body.yourTargetAmount, '100')
  assert.ok(String(mine.body.unsignedXdr).length > 0)

  // Deniz has no share in the backup plan, so its body is never handed over.
  const notMine = await client.send('GET', `/v1/orders/${orderId}/plans/B`, undefined, {
    cookie: deniz,
  })
  assert.equal(notMine.status, 403)

  const signedXdr = harness.signAs('ege', String(mine.body.unsignedXdr))
  const stale = await client.send(
    'POST',
    `/v1/plans/${'0'.repeat(64)}/approvals`,
    { participantId: 'ege', variant: 'A', signedXdr },
    { cookie: ege },
  )
  assert.equal(stale.status, 409)
  assert.equal(stale.body.code, 'stale_plan')

  const impersonation = await client.send(
    'POST',
    `/v1/plans/${String(mine.body.bodyHash)}/approvals`,
    { participantId: 'emir', variant: 'A', signedXdr },
    { cookie: ege },
  )
  assert.equal(impersonation.status, 403)

  const accepted = await client.send(
    'POST',
    `/v1/plans/${String(mine.body.bodyHash)}/approvals`,
    { participantId: 'ege', variant: 'A', signedXdr },
    { cookie: ege },
  )
  assert.equal(accepted.status, 201)
  assert.equal(accepted.body.signedCount, 1)
  assert.equal(accepted.body.required, 3)

  const room = await client.send('GET', `/v1/orders/${orderId}`, undefined, { cookie: ege })
  assert.equal(room.status, 200)
  assert.equal(room.body.viewerRole, 'participant')
  const plans = room.body.plans as { variant: string; signedBy: string[] }[]
  assert.deepEqual(plans.find((plan) => plan.variant === 'A')?.signedBy, ['ege'])
  // One signature is not a collection. The settled amount stays at zero.
  assert.equal(room.body.settledAmount, '0.0000000')
})

test('A stale If-Match is refused with 412 and a flood is refused with 429', async (t) => {
  const harness = await createHarness()
  const client = await startClient(harness)
  t.after(async () => {
    await client.close()
    await harness.close()
  })
  const session = await client.send('POST', '/v1/merchant/session', { key: 'test-key' })
  const asMerchant = { cookie: String(session.cookie) }
  const created = await client.send('POST', '/v1/orders', orderBody(harness, 'Z-1'), asMerchant)
  const orderId = String(created.body.orderId)
  const view = await client.send('GET', `/v1/orders/${orderId}`, undefined, asMerchant)
  const version = Number(view.body.version)

  const stale = await client.send(
    'POST',
    `/v1/orders/${orderId}/attempts`,
    {},
    { ...asMerchant, 'if-match': `"${version - 1}"` },
  )
  assert.equal(stale.status, 412)
  assert.equal(stale.body.code, 'stale_version')

  // The current version is accepted, so the gate blocks staleness rather than every caller.
  const current = await client.send(
    'POST',
    `/v1/orders/${orderId}/attempts`,
    {},
    { ...asMerchant, 'if-match': `"${version}"` },
  )
  assert.notEqual(current.status, 412)

  let throttled = 0
  for (let attempt = 0; attempt < 140; attempt += 1) {
    const response = await client.send('GET', `/v1/orders/${orderId}`, undefined, asMerchant)
    if (response.status === 429) throttled += 1
  }
  assert.ok(throttled > 0, 'the limiter must refuse a sustained flood')
})

test('A collected signature moves the order version so no reader sees a stale room', async (t) => {
  const harness = await createHarness()
  const client = await startClient(harness)
  t.after(async () => {
    await client.close()
    await harness.close()
  })
  const session = await client.send('POST', '/v1/merchant/session', { key: 'test-key' })
  const asMerchant = { cookie: String(session.cookie) }
  const created = await client.send('POST', '/v1/orders', orderBody(harness, 'V-1'), asMerchant)
  const orderId = String(created.body.orderId)
  const invites = created.body.invites as { participantId: string; code: string }[]

  const cookies: Record<string, string> = {}
  for (const invite of invites) {
    const redeemed = await client.send('POST', '/v1/invites/redeem', { code: invite.code })
    cookies[invite.participantId] = String(redeemed.cookie)
    const keypair = harness.wallets[invite.participantId]
    assert.ok(keypair)
    await client.send(
      'POST',
      `/v1/orders/${orderId}/participants`,
      { address: keypair.publicKey() },
      { cookie: String(redeemed.cookie) },
    )
  }
  await client.send('POST', `/v1/orders/${orderId}/attempts`, {}, asMerchant)
  const before = await client.send('GET', `/v1/orders/${orderId}`, undefined, asMerchant)
  const beforeVersion = Number(before.body.version)

  const ege = cookies.ege
  assert.ok(ege)
  const plan = await client.send('GET', `/v1/orders/${orderId}/plans/A`, undefined, { cookie: ege })
  const signedXdr = harness.signAs('ege', String(plan.body.unsignedXdr))
  await client.send(
    'POST',
    `/v1/plans/${String(plan.body.bodyHash)}/approvals`,
    { participantId: 'ege', variant: 'A', signedXdr },
    { cookie: ege },
  )

  const after = await client.send('GET', `/v1/orders/${orderId}`, undefined, asMerchant)
  assert.ok(
    Number(after.body.version) > beforeVersion,
    'a signature must raise the version a reader compares',
  )
  const plans = after.body.plans as { variant: string; signedBy: string[] }[]
  assert.deepEqual(plans.find((entry) => entry.variant === 'A')?.signedBy, ['ege'])
})
