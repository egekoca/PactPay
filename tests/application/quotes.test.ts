import assert from 'node:assert/strict'
import test from 'node:test'
import { submitApproval } from '../../src/application/approvals.ts'
import { openAttempt } from '../../src/application/attempt.ts'
import { createOrder } from '../../src/application/createOrder.ts'
import { bindAddress, redeemInvite } from '../../src/application/membership.ts'
import { releaseOrder } from '../../src/application/release.ts'
import type { AssetRef } from '../../src/domain/asset.ts'
import type { OrderTerms } from '../../src/domain/terms.ts'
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

async function joinAll(harness: Harness, bookingRef: string) {
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef,
    terms: convertingTerms(harness.terms),
    participants: people,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  assert.equal(created.ok, true)
  if (!created.ok) throw new Error('order refused')
  for (const invite of created.value.invites) {
    const member = await redeemInvite(harness.services, invite.code)
    if (!member.ok) throw new Error('invite refused')
    const keypair = harness.wallets[invite.participantId]
    if (!keypair) throw new Error('missing wallet')
    await bindAddress(harness.services, member.value, keypair.publicKey())
  }
  return created.value.orderId
}

test('A conversion cap inside the live band opens an attempt', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  harness.network.setQuote({ kind: 'quoted', sourceAmount: '1200' })
  const orderId = await joinAll(harness, 'FX-OK')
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
  const orderId = await joinAll(harness, 'FX-WIDE')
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
  const orderId = await joinAll(harness, 'FX-NONE')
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
  const orderId = await joinAll(harness, 'FX-BREAK')
  assert.equal(
    (await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })).ok,
    true,
  )
  const snapshot = await harness.services.store.readSnapshot(orderId)
  const plan = snapshot?.plans.find((entry) => entry.variant === 'A')
  if (!plan) throw new Error('no plan')
  for (const participantId of ['ege', 'emir']) {
    const sent = await submitApproval(harness.services, {
      orderId,
      participantId,
      variant: 'A',
      signedXdr: harness.signAs(participantId, plan.unsignedXdr),
    })
    assert.equal(sent.ok, true)
  }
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
