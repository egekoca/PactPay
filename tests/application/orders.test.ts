import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import { openAttempt } from '../../src/application/attempt.ts'
import { createOrder } from '../../src/application/createOrder.ts'
import { bindAddress } from '../../src/application/membership.ts'
import type { Services } from '../../src/application/ports.ts'
import type { OrderTerms } from '../../src/domain/terms.ts'
import { createBooking, joinBooking } from '../support/booking.ts'
import { createHarness, type Harness } from '../support/harness.ts'

async function start(t: TestContext) {
  const harness = await createHarness()
  t.after(() => harness.close())
  return harness
}

const place = (harness: Harness, terms: OrderTerms) =>
  createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef: 'TERMS',
    terms,
    participants: ['ege', 'emir', 'deniz'].map((id) => ({ id, displayName: id })),
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })

function mistype(address: string): string {
  const last = address.at(-1) === 'A' ? 'B' : 'A'
  return address.slice(0, -1) + last
}

test('An order cannot name a network the server does not settle on', async (t) => {
  const harness = await start(t)
  const targetAsset = { ...harness.terms.targetAsset, network: 'PUBLIC' as const }
  const plans = harness.terms.plans.map((plan) => ({
    ...plan,
    legs: plan.legs.map((leg) => ({ ...leg, sourceAsset: targetAsset })),
  }))
  const refused = await place(harness, { ...harness.terms, targetAsset, plans })
  assert.deepEqual(refused, { ok: false, error: 'invalid_terms', detail: 'network' })
})

test('A mistyped address is refused before anyone is invited or bound', async (t) => {
  const harness = await start(t)
  const destination = mistype(harness.terms.destination)
  assert.deepEqual(await place(harness, { ...harness.terms, destination }), {
    ok: false,
    error: 'invalid_terms',
    detail: 'destination',
  })
  const targetAsset = {
    ...harness.terms.targetAsset,
    issuer: mistype(harness.terms.targetAsset.issuer ?? ''),
  }
  const plans = harness.terms.plans.map((plan) => ({
    ...plan,
    legs: plan.legs.map((leg) => ({ ...leg, sourceAsset: targetAsset })),
  }))
  assert.deepEqual(await place(harness, { ...harness.terms, targetAsset, plans }), {
    ok: false,
    error: 'invalid_terms',
    detail: 'issuer',
  })
  const { orderId } = await createBooking(harness, 'BIND')
  const bound = await bindAddress(
    harness.services,
    { orderId, participantId: 'ege' },
    mistype(Keypair.random().publicKey()),
  )
  assert.equal(bound.ok, false)
})

test('Without a plan B the order can be rebuilt as soon as plan A lapses', async (t) => {
  const harness = await start(t)
  const { terms, merchantId, network, services } = harness
  const onlyA = { ...terms, plans: terms.plans.filter((plan) => plan.variant === 'A') }
  const orderId = await joinBooking(harness, 'ONLY-A', { terms: onlyA })
  assert.equal((await openAttempt(services, { orderId, merchantId })).ok, true)
  network.advanceTo(network.nowSeconds() + 601)
  assert.equal((await openAttempt(services, { orderId, merchantId })).ok, true)

  const withBackup = await joinBooking(harness, 'WITH-B')
  network.advanceTo(network.nowSeconds() + 2000)
  assert.equal((await openAttempt(services, { orderId: withBackup, merchantId })).ok, true)
  network.advanceTo(network.nowSeconds() + 601)
  assert.equal((await openAttempt(services, { orderId: withBackup, merchantId })).ok, false)
})

test('A wallet change during plan building never leaves plans on the old address', async (t) => {
  const harness = await start(t)
  const { merchantId, services } = harness
  const orderId = await joinBooking(harness, 'SWAP')
  const replacement = Keypair.random().publicKey()
  const racing: Services = {
    ...services,
    ledger: {
      ...services.ledger,
      buildPlans: async (request) => {
        const built = await services.ledger.buildPlans(request)
        const swapped = await bindAddress(services, { orderId, participantId: 'ege' }, replacement)
        assert.equal(swapped.ok, true)
        return built
      },
    },
  }
  const refused = await openAttempt(racing, { orderId, merchantId })
  assert.equal(refused.ok, false)
  assert.equal((await services.store.readSnapshot(orderId))?.attempt, undefined)
})

test('An address cannot change once an attempt is stored', async (t) => {
  const harness = await start(t)
  const { merchantId, services } = harness
  const orderId = await joinBooking(harness, 'LATE-SWAP')
  await openAttempt(services, { orderId, merchantId })
  const moved = await services.store.setParticipantAddress(
    orderId,
    'ege',
    Keypair.random().publicKey(),
  )
  assert.equal(moved, false)
})
