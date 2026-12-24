import assert from 'node:assert/strict'
import test from 'node:test'
import { openAttempt } from '../../src/application/attempt.ts'
import { publishStep } from '../../src/application/publish.ts'
import { offerRefund, submitRefund } from '../../src/application/refunds.ts'
import { releaseOrder } from '../../src/application/release.ts'
import { buildRefund } from '../../src/domain/refund.ts'
import { createBooking, joinBooking, signPlan } from '../support/booking.ts'
import { createHarness, type Harness } from '../support/harness.ts'

async function settleOrder(harness: Harness, bookingRef: string) {
  const orderId = await joinBooking(harness, bookingRef)
  await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await releaseOrder(harness.services, { orderId, merchantId: harness.merchantId, variant: 'A' })
  const report = await publishStep(harness.services)
  assert.equal(report?.stage, 'SETTLED')
  return orderId
}

test('A refund returns the settled plan total to its actual payers', () => {
  const terms = {
    destination: 'GBOCJWHIBXAADAWF62W7H2UIAS7EXV4MRL6674P5I2EFHQ47YOV6JWFW',
    targetAsset: {
      network: 'TESTNET' as const,
      code: 'PPUSD',
      issuer: 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX',
    },
    targetTotalAmount: '300',
    plans: [
      {
        variant: 'A' as const,
        legs: ['ege', 'emir', 'deniz'].map((payerId) => ({
          payerId,
          sourceAsset: {
            network: 'TESTNET' as const,
            code: 'PPUSD',
            issuer: 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX',
          },
          sourceMaxAmount: undefined,
          targetAmount: '100',
        })),
      },
      {
        variant: 'B' as const,
        legs: ['ege', 'emir'].map((payerId) => ({
          payerId,
          sourceAsset: {
            network: 'TESTNET' as const,
            code: 'PPUSD',
            issuer: 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX',
          },
          sourceMaxAmount: undefined,
          targetAmount: '150',
        })),
      },
    ],
  }
  const forBackup = buildRefund(terms, 'B')
  assert.equal(forBackup.ok, true)
  if (forBackup.ok) {
    // Only the two who actually paid plan B are refunded, at their own amounts.
    assert.deepEqual(
      forBackup.plan.legs.map((leg) => `${leg.payerId}:${leg.amount}`),
      ['ege:150', 'emir:150'],
    )
  }
  const unsettled = buildRefund(terms, undefined)
  assert.equal(unsettled.ok, false)
  if (!unsettled.ok) assert.equal(unsettled.reason, 'not_settled')
})

test('An unsettled order cannot be refunded', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await createBooking(harness, 'RF-OPEN')
  const refused = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.error, 'invalid_state')
})

test('A settled order offers an unsigned refund the merchant must authorize', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const orderId = await settleOrder(harness, 'RF-ONE')
  const offer = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(offer.ok, true)
  if (!offer.ok) return
  assert.equal(offer.value.total, '300')
  assert.match(offer.value.bodyHash, /^[0-9a-f]{64}$/)
  // The offer alone moves nothing; the refund row is only REQUESTED.
  const row = await harness.services.store.readRefund(orderId)
  assert.equal(row?.state, 'REQUESTED')
  const stranger = await offerRefund(harness.services, orderId, 'another-merchant')
  assert.equal(stranger.ok, false)
})

test('A refund cannot be submitted without a request and never runs twice', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const orderId = await settleOrder(harness, 'RF-TWICE')
  const early = await submitRefund(harness.services, orderId, harness.merchantId, 'not-xdr')
  assert.equal(early.ok, false)
  if (!early.ok) assert.equal(early.error, 'invalid_state')

  const offer = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(offer.ok, true)
  await harness.services.store.markRefund(orderId, 'CONFIRMED', 'a'.repeat(64))
  const again = await submitRefund(harness.services, orderId, harness.merchantId, 'anything')
  assert.equal(again.ok, true)
  if (again.ok) assert.equal(again.value.state, 'CONFIRMED')
  const second = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(second.ok, false)
  if (!second.ok) assert.equal(second.error, 'conflict')
})

test('A payer who cannot receive the asset blocks the refund offer', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const orderId = await settleOrder(harness, 'RF-NOTRUST')
  // Someone who paid by conversion may hold no trustline for the asset being returned.
  harness.network.setCanReceive(false)
  const refused = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(refused.ok, false)
  if (!refused.ok) {
    assert.equal(refused.error, 'not_ready')
    assert.match(refused.detail, /cannot receive PPUSD/)
  }
  // No refund row is opened for an offer that was never made.
  assert.equal(await harness.services.store.readRefund(orderId), undefined)

  harness.network.setCanReceive(true)
  const allowed = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(allowed.ok, true)
})
