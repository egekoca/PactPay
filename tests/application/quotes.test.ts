import assert from 'node:assert/strict'
import test from 'node:test'
import { openAttempt } from '../../src/application/attempt.ts'
import { releaseOrder } from '../../src/application/release.ts'
import type { AssetRef } from '../../src/domain/asset.ts'
import type { OrderTerms } from '../../src/domain/terms.ts'
import { joinBooking, signPlan } from '../support/booking.ts'
import { createHarness, type Harness } from '../support/harness.ts'

const people = [
  { id: 'ege', displayName: 'Ege' },
  { id: 'emir', displayName: 'Emir' },
]

function convertingTerms(base: OrderTerms): OrderTerms {
  const xlm: AssetRef = { network: 'TESTNET', code: 'XLM', issuer: undefined }
  return {
    ...base,
    plans: [
      {
        variant: 'A',
        legs: [
          {
            payerId: 'ege',
            sourceAsset: base.targetAsset,
            sourceMaxAmount: undefined,
            targetAmount: '150',
          },
          { payerId: 'emir', sourceAsset: xlm, sourceMaxAmount: '1200', targetAmount: '150' },
        ],
      },
    ],
  }
}

const joinPair = (harness: Harness, bookingRef: string) =>
  joinBooking(harness, bookingRef, {
    terms: convertingTerms(harness.terms),
    participants: people,
  })

test('A conversion cap inside the live band opens an attempt', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  harness.network.setQuote({ kind: 'quoted', sourceAmount: '1200' })
  const orderId = await joinPair(harness, 'FX-OK')
  const opened = await openAttempt(harness.services, {
    orderId,
    merchantId: harness.merchantId,
  })
  assert.equal(opened.ok, true)
})

test('A cap far from the live reference is refused before any wallet sees it', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  // The signed cap is 1200 while the network needs 2000, far outside the three percent band.
  harness.network.setQuote({ kind: 'quoted', sourceAmount: '2000' })
  const orderId = await joinPair(harness, 'FX-WIDE')
  const refused = await openAttempt(harness.services, {
    orderId,
    merchantId: harness.merchantId,
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) {
    assert.equal(refused.error, 'invalid_terms')
    assert.match(refused.detail, /quote ege:|quote emir:outside band/)
  }
})

test('No trustworthy route disables the conversion instead of signing blind', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  harness.network.setQuote({ kind: 'unavailable', detail: 'no route' })
  const orderId = await joinPair(harness, 'FX-NONE')
  const refused = await openAttempt(harness.services, {
    orderId,
    merchantId: harness.merchantId,
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.detail, /no route/)
})

test('A rate that breaks after signing stops the release with a stale quote', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  harness.network.setQuote({ kind: 'quoted', sourceAmount: '1200' })
  const orderId = await joinPair(harness, 'FX-BREAK')
  assert.equal(
    (await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })).ok,
    true,
  )
  await signPlan(harness, orderId, 'A', ['ege', 'emir'])
  // Everything is signed, then the market moves past the band before publication.
  harness.network.setQuote({ kind: 'quoted', sourceAmount: '2000' })
  const refused = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.detail, /stale_quote/)
  assert.equal(harness.network.submissions(), 0)
})
