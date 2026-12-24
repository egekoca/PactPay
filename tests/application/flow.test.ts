import assert from 'node:assert/strict'
import test from 'node:test'
import { submitApproval } from '../../src/application/approvals.ts'
import { openAttempt } from '../../src/application/attempt.ts'
import { createOrder } from '../../src/application/createOrder.ts'
import { bindAddress, redeemInvite } from '../../src/application/membership.ts'
import type { OrderSnapshot } from '../../src/application/ports.ts'
import { publishStep, reconcile } from '../../src/application/publish.ts'
import { releaseOrder } from '../../src/application/release.ts'
import type { PlanVariant } from '../../src/domain/terms.ts'
import { createHarness, type Harness } from '../support/harness.ts'

const people = [
  { id: 'ege', displayName: 'Ege' },
  { id: 'emir', displayName: 'Emir' },
  { id: 'deniz', displayName: 'Deniz' },
]

async function openOrder(harness: Harness, bookingRef: string) {
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef,
    terms: harness.terms,
    participants: people,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  assert.equal(created.ok, true)
  if (!created.ok) throw new Error('order not created')
  for (const invite of created.value.invites) {
    const member = await redeemInvite(harness.services, invite.code)
    assert.equal(member.ok, true)
    if (!member.ok) throw new Error('invite refused')
    const keypair = harness.wallets[invite.participantId]
    if (!keypair) throw new Error('missing wallet')
    const bound = await bindAddress(harness.services, member.value, keypair.publicKey())
    assert.equal(bound.ok, true)
  }
  const attempt = await openAttempt(harness.services, {
    orderId: created.value.orderId,
    merchantId: harness.merchantId,
  })
  assert.equal(attempt.ok, true)
  return { orderId: created.value.orderId, invites: created.value.invites }
}

async function snapshotOf(harness: Harness, orderId: string): Promise<OrderSnapshot> {
  const snapshot = await harness.services.store.readSnapshot(orderId)
  if (!snapshot) throw new Error('order vanished')
  return snapshot
}

async function signPlan(harness: Harness, orderId: string, variant: PlanVariant, who: string[]) {
  const snapshot = await snapshotOf(harness, orderId)
  const plan = snapshot.plans.find((entry) => entry.variant === variant)
  if (!plan) throw new Error(`plan ${variant} missing`)
  const results = []
  for (const participantId of who) {
    results.push(
      await submitApproval(harness.services, {
        orderId,
        participantId,
        variant,
        signedXdr: harness.signAs(participantId, plan.unsignedXdr),
      }),
    )
  }
  return { plan, results }
}

test('Three payers fund one booking and exactly one receipt is produced', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-A')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])

  const released = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(released.ok, true)
  const report = await publishStep(harness.services)
  assert.equal(report?.stage, 'SETTLED')

  const settled = await snapshotOf(harness, orderId)
  assert.equal(settled.order.status, 'PAID')
  assert.equal(settled.settlement?.creditedAmount, '300.0000000')
  assert.equal(settled.settlement?.variant, 'A')
  assert.equal(settled.attempt?.stage, 'SETTLED')
  assert.equal(
    settled.settlement?.transactionHash,
    settled.plans.find((p) => p.variant === 'A')?.bodyHash,
  )
})

test('The backup plan cannot be released once the main plan has paid', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-B')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await signPlan(harness, orderId, 'B', ['ege', 'emir'])
  await releaseOrder(harness.services, { orderId, merchantId: harness.merchantId, variant: 'A' })
  await publishStep(harness.services)

  const again = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'B',
  })
  assert.equal(again.ok, false)
  if (!again.ok) assert.match(again.detail, /stop:paid/)
  assert.equal(harness.network.submissions(), 1)
})

test('A signature collected for the main plan does not release the backup', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-C')
  const { plan } = await signPlan(harness, orderId, 'A', ['ege', 'emir'])

  const crossed = await submitApproval(harness.services, {
    orderId,
    participantId: 'ege',
    variant: 'B',
    signedXdr: harness.signAs('ege', plan.unsignedXdr),
  })
  assert.equal(crossed.ok, false)
  if (!crossed.ok) {
    assert.equal(crossed.error, 'invalid_signature')
    assert.equal(crossed.detail, 'body_mismatch')
  }
})

test('A participant with no share in a plan cannot sign it', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-D')
  const snapshot = await snapshotOf(harness, orderId)
  const backup = snapshot.plans.find((entry) => entry.variant === 'B')
  if (!backup) throw new Error('missing backup')
  const refused = await submitApproval(harness.services, {
    orderId,
    participantId: 'deniz',
    variant: 'B',
    signedXdr: harness.signAs('deniz', backup.unsignedXdr),
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.error, 'forbidden')
})

test('Another participant cannot submit a signature for someone else', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-E')
  const snapshot = await snapshotOf(harness, orderId)
  const main = snapshot.plans.find((entry) => entry.variant === 'A')
  if (!main) throw new Error('missing plan')
  const refused = await submitApproval(harness.services, {
    orderId,
    participantId: 'emir',
    variant: 'A',
    signedXdr: harness.signAs('deniz', main.unsignedXdr),
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.detail, 'bad_signature')
})

test('An incomplete plan is never released', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-F')
  await signPlan(harness, orderId, 'A', ['ege', 'emir'])
  const refused = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.detail, /payer_signatures/)
  assert.equal(harness.network.submissions(), 0)
})

test('The backup settles alone after the main window closes', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-G')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await signPlan(harness, orderId, 'B', ['ege', 'emir'])
  const snapshot = await snapshotOf(harness, orderId)
  const windows = snapshot.attempt?.windows
  if (!windows) throw new Error('no windows')

  harness.network.advanceTo(windows.backupStartSeconds)
  const mainRefused = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(mainRefused.ok, false)

  const backup = snapshot.plans.find((plan) => plan.variant === 'B')
  assert.ok(backup)
  const command = { orderId, merchantId: harness.merchantId, variant: 'B' } as const
  for (const confirmation of [{}, { inventoryConfirmedFor: '0'.repeat(64) }]) {
    const refused = await releaseOrder(harness.services, { ...command, ...confirmation })
    assert.equal(refused.ok, false)
    if (!refused.ok) assert.equal(refused.detail, 'wait:inventory')
  }
  assert.equal(await publishStep(harness.services), undefined)
  const released = await releaseOrder(harness.services, {
    ...command,
    inventoryConfirmedFor: backup.bodyHash,
  })
  assert.equal(released.ok, true)
  const report = await publishStep(harness.services)
  assert.equal(report?.stage, 'SETTLED')
  const settled = await snapshotOf(harness, orderId)
  assert.equal(settled.settlement?.variant, 'B')
  assert.equal(settled.settlement?.creditedAmount, '300.0000000')
})

test('Both windows closed means no plan can be released', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-H')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  const snapshot = await snapshotOf(harness, orderId)
  const windows = snapshot.attempt?.windows
  if (!windows) throw new Error('no windows')
  harness.network.advanceTo(windows.backupEndSeconds + 1)
  const refused = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.detail, /expired/)
})

test('An unresolved submission locks the order instead of charging again', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-I')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await releaseOrder(harness.services, { orderId, merchantId: harness.merchantId, variant: 'A' })

  harness.network.dropSubmissions(true)
  const lost = await publishStep(harness.services)
  assert.equal(lost?.stage, 'UNKNOWN')
  const held = await snapshotOf(harness, orderId)
  assert.equal(held.attempt?.stage, 'UNKNOWN')
  assert.ok(held.attempt?.expectedHash)

  const blocked = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'B',
  })
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.match(blocked.detail, /reconcile/)

  harness.network.dropSubmissions(false)
  const recovered = await reconcile(harness.services, orderId)
  assert.equal(recovered?.stage, 'UNKNOWN')
  const stillHeld = await snapshotOf(harness, orderId)
  assert.equal(stillHeld.attempt?.stage, 'UNKNOWN')
  assert.equal(stillHeld.order.status, 'OPEN')
})

test('Parallel releases collapse into one publication', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-J')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  const command = { orderId, merchantId: harness.merchantId, variant: 'A' as const }
  const first = await releaseOrder(harness.services, command)
  const second = await releaseOrder(harness.services, command)
  assert.equal(first.ok, true)
  assert.equal(second.ok, false)
  await publishStep(harness.services)
  const extra = await publishStep(harness.services)
  assert.equal(extra, undefined)
  assert.equal(harness.network.submissions(), 1)
})

test('A stale ledger stops the decision before any signature is prepared', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-K')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  harness.network.setFresh(false)
  const refused = await releaseOrder(harness.services, {
    orderId,
    merchantId: harness.merchantId,
    variant: 'A',
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.detail, /reconcile/)
})

test('A merchant cannot release another merchant order', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'LIS-L')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  const refused = await releaseOrder(harness.services, {
    orderId,
    merchantId: '00000000-0000-4000-a000-0000000000ff',
    variant: 'A',
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.error, 'forbidden')
})

test('An invite works once and a second attempt is refused', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef: 'LIS-M',
    terms: harness.terms,
    participants: people,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  assert.equal(created.ok, true)
  if (!created.ok) return
  const code = created.value.invites[0]?.code
  if (!code) throw new Error('no invite')
  assert.equal((await redeemInvite(harness.services, code)).ok, true)
  const reused = await redeemInvite(harness.services, code)
  assert.equal(reused.ok, false)
  if (!reused.ok) assert.equal(reused.error, 'conflict')
})

test('Two participants cannot register the same wallet address', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef: 'LIS-N',
    terms: harness.terms,
    participants: people,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  assert.equal(created.ok, true)
  if (!created.ok) return
  const shared = harness.wallets.ege
  if (!shared) throw new Error('no wallet')
  const members = []
  for (const invite of created.value.invites.slice(0, 2)) {
    const member = await redeemInvite(harness.services, invite.code)
    if (member.ok) members.push(member.value)
  }
  const first = members[0]
  const second = members[1]
  if (!first || !second) throw new Error('missing members')
  assert.equal((await bindAddress(harness.services, first, shared.publicKey())).ok, true)
  const clash = await bindAddress(harness.services, second, shared.publicKey())
  assert.equal(clash.ok, false)
  if (!clash.ok) assert.equal(clash.error, 'conflict')
})

test('An attempt cannot open until every payer has an address', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef: 'LIS-O',
    terms: harness.terms,
    participants: people,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  assert.equal(created.ok, true)
  if (!created.ok) return
  const refused = await openAttempt(harness.services, {
    orderId: created.value.orderId,
    merchantId: harness.merchantId,
  })
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.error, 'not_ready')
})

test('Reconnecting the same wallet during collection preserves approvals and rejects a switch', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'RECONNECT')
  await signPlan(harness, orderId, 'A', ['ege'])
  const member = { orderId, participantId: 'ege' }
  const before = await snapshotOf(harness, orderId)
  const wallet = harness.wallets.ege
  const other = harness.wallets.emir
  assert.ok(wallet && other)
  assert.equal((await bindAddress(harness.services, member, wallet.publicKey())).ok, true)
  assert.equal((await bindAddress(harness.services, member, other.publicKey())).ok, false)
  const after = await snapshotOf(harness, orderId)
  assert.equal(after.order.version, before.order.version)
  assert.deepEqual(after.approvals, before.approvals)
})

test('A conflicting network hash stays locked until the original payment is recovered', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'HASH-CHECK')
  const { plan } = await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await releaseOrder(harness.services, { orderId, merchantId: harness.merchantId, variant: 'A' })
  const ledger = harness.services.ledger
  const conflicting = {
    ...harness.services,
    ledger: {
      ...ledger,
      submit: async (signedXdr: string) => {
        await ledger.submit(signedXdr)
        return {
          kind: 'included_failure',
          transactionHash: '0'.repeat(64),
          detail: 'tx_failed',
        } as const
      },
      lookup: async () =>
        ({ kind: 'settled', transactionHash: '0'.repeat(64), ledgerSequence: 5001 }) as const,
    },
  }
  const report = await publishStep(conflicting)
  assert.equal(report?.stage, 'UNKNOWN')
  assert.equal(report?.transactionHash, plan.bodyHash)
  assert.equal((await reconcile(conflicting, orderId))?.transactionHash, plan.bodyHash)
  assert.equal((await snapshotOf(harness, orderId)).attempt?.stage, 'UNKNOWN')
  const recovered = await reconcile(harness.services, orderId)
  assert.equal(recovered?.stage, 'SETTLED')
  assert.equal((await snapshotOf(harness, orderId)).settlement?.transactionHash, plan.bodyHash)
  assert.equal(harness.network.submissions(), 1)
})

test('Conflicting credit evidence after ledger success never unlocks a second collection', async (t) => {
  const harness = await createHarness()
  t.after(() => harness.close())
  const { orderId } = await openOrder(harness, 'CREDIT-CHECK')
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await releaseOrder(harness.services, { orderId, merchantId: harness.merchantId, variant: 'A' })
  const report = await publishStep({
    ...harness.services,
    ledger: {
      ...harness.services.ledger,
      credits: async () => ({ succeeded: true, ledgerSequence: 5001, credits: [] }),
    },
  })
  assert.equal(report?.stage, 'UNKNOWN')
  const retry = await openAttempt(harness.services, { orderId, merchantId: harness.merchantId })
  assert.equal(retry.ok, false)
  assert.equal((await reconcile(harness.services, orderId))?.stage, 'SETTLED')
  assert.equal(harness.network.submissions(), 1)
})
