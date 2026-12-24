import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { openAttempt } from '../../src/application/attempt.ts'
import type { LedgerPort, Services } from '../../src/application/ports.ts'
import { publishStep, recover } from '../../src/application/publish.ts'
import { offerRefund, readBackRefund, submitRefund } from '../../src/application/refunds.ts'
import { releaseOrder } from '../../src/application/release.ts'
import { joinBooking, signPlan } from '../support/booking.ts'
import { createHarness, type Harness } from '../support/harness.ts'

async function releasedOrder(t: TestContext, bookingRef: string) {
  const harness = await createHarness()
  t.after(() => harness.close())
  const orderId = await joinBooking(harness, bookingRef)
  await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  const released = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(released.ok, true)
  return { harness, orderId }
}

async function offeredRefund(t: TestContext, bookingRef: string) {
  const { harness, orderId } = await releasedOrder(t, bookingRef)
  assert.equal((await publishStep(harness.services, orderId))?.stage, 'SETTLED')
  const offer = await offerRefund(harness.services, orderId, harness.merchantId)
  if (!offer.ok) throw new Error(offer.detail)
  return { harness, orderId, unsignedXdr: offer.value.unsignedXdr }
}

const withLedger = (harness: Harness, change: Partial<LedgerPort>): Services => ({
  ...harness.services,
  ledger: { ...harness.services.ledger, ...change },
})

function signAsMerchant(harness: Harness, unsignedXdr: string): string {
  const transaction = TransactionBuilder.fromXDR(
    unsignedXdr,
    harness.network.config.networkPassphrase,
  )
  transaction.sign(harness.merchant)
  return transaction.toXDR()
}

const ageClaim = (harness: Harness) =>
  harness.sql.query("UPDATE publish_jobs SET claimed_at = now() - interval '5 minutes'")

test('A release interrupted before broadcast is finished once by the merchant', async (t) => {
  const { harness, orderId } = await releasedOrder(t, 'CUT-SHORT')
  await harness.services.store.claimPublishJob(orderId)
  assert.equal(await recover(harness.services, orderId), undefined)
  await ageClaim(harness)
  assert.equal((await recover(harness.services, orderId))?.stage, 'SETTLED')
  assert.equal(await recover(harness.services, orderId), undefined)
  assert.equal(harness.network.submissions(), 1)
})

test('Two publishers holding the same job broadcast it once', async (t) => {
  const { harness, orderId } = await releasedOrder(t, 'TWO-HANDS')
  let takeover: Promise<unknown> | undefined
  const slow = withLedger(harness, {
    bodyHash: async (unsignedXdr) => {
      await ageClaim(harness)
      takeover ??= publishStep(harness.services, orderId)
      await takeover
      return harness.services.ledger.bodyHash(unsignedXdr)
    },
  })
  assert.equal(await publishStep(slow, orderId), undefined)
  assert.equal(harness.network.submissions(), 1)
  assert.equal((await harness.services.store.readSnapshot(orderId))?.order.status, 'PAID')
})

test('A release that cannot be signed fails and lets the merchant start again', async (t) => {
  const { harness, orderId } = await releasedOrder(t, 'LOST-KEY')
  const rotated = withLedger(harness, { channelAddress: Keypair.random().publicKey() })
  assert.equal((await publishStep(rotated, orderId))?.stage, 'FAILED')
  assert.equal((await harness.services.store.readSnapshot(orderId))?.attempt?.stage, 'FAILED')
  const retry = await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })
  assert.equal(retry.ok, true)
  assert.equal(harness.network.submissions(), 0)
})

test('A refund that pays anyone but the original payers is never broadcast', async (t) => {
  const { harness, orderId, unsignedXdr } = await offeredRefund(t, 'RF-SWAP')
  const { networkPassphrase } = harness.network.config
  const offered = TransactionBuilder.fromXDR(unsignedXdr, networkPassphrase)
  if ('innerTransaction' in offered) throw new Error('unexpected fee bump')
  const { code, issuer } = harness.terms.targetAsset
  const builder = TransactionBuilder.cloneFrom(offered).clearOperations()
  for (let index = 0; index < 3; index += 1)
    builder.addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: new Asset(code, issuer),
        amount: '100',
      }),
    )
  const before = harness.network.submissions()
  for (const signedXdr of [
    signAsMerchant(harness, builder.build().toXDR()),
    unsignedXdr,
    'not-xdr',
  ]) {
    const refused = await submitRefund(harness.services, orderId, harness.merchantId, signedXdr)
    assert.equal(refused.ok, false)
    if (!refused.ok) assert.equal(refused.error, 'invalid_signature')
  }
  assert.equal(harness.network.submissions(), before)
  assert.equal((await harness.services.store.readRefund(orderId))?.state, 'REQUESTED')
})

test('A refund whose response was lost is re-read and never offered twice', async (t) => {
  const { harness, orderId, unsignedXdr } = await offeredRefund(t, 'RF-LOST')
  const { ledger } = harness.services
  const lossy = withLedger(harness, {
    submit: async (signedXdr) => {
      assert.equal((await ledger.submit(signedXdr)).kind, 'settled')
      return { kind: 'unresolved', detail: 'connection lost' }
    },
  })
  const signedXdr = signAsMerchant(harness, unsignedXdr)
  const sent = await submitRefund(lossy, orderId, harness.merchantId, signedXdr)
  assert.equal(sent.ok && sent.value.state, 'UNKNOWN')
  const second = await offerRefund(harness.services, orderId, harness.merchantId)
  assert.equal(second.ok, false)
  const count = harness.network.submissions()
  const pending = await harness.services.store.readSnapshot(orderId)
  assert.ok(pending)
  const seen = await readBackRefund(harness.services, pending)
  assert.equal(seen?.ok && seen.value.state, 'CONFIRMED')
  const read = await submitRefund(harness.services, orderId, harness.merchantId, signedXdr)
  assert.equal(read.ok && read.value.state, 'CONFIRMED')
  assert.equal(harness.network.submissions(), count)
})

test('Parallel submissions of one refund broadcast it once', async (t) => {
  const { harness, orderId, unsignedXdr } = await offeredRefund(t, 'RF-PAIR')
  const signedXdr = signAsMerchant(harness, unsignedXdr)
  const before = harness.network.submissions()
  await Promise.all(
    [1, 2].map(() => submitRefund(harness.services, orderId, harness.merchantId, signedXdr)),
  )
  assert.equal(harness.network.submissions(), before + 1)
  assert.equal((await harness.services.store.readRefund(orderId))?.state, 'CONFIRMED')
})
