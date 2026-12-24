import { buildRefund } from '../domain/refund.ts'
import type { OrderSnapshot, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type RefundOffer = Readonly<{ bodyHash: string; unsignedXdr: string; total: string }>
export type RefundResult = Readonly<{ state: string; transactionHash: string | undefined }>

const refundHoldSeconds = 600

function payouts(snapshot: OrderSnapshot) {
  const plan = buildRefund(snapshot.order.terms, snapshot.settlement?.variant)
  if (!plan.ok) return plan
  const addressed = plan.plan.legs.map((leg) => {
    const participant = snapshot.participants.find((entry) => entry.participantId === leg.payerId)
    return { destination: participant?.address ?? '', amount: leg.amount }
  })
  if (addressed.some((entry) => entry.destination === '')) {
    return { ok: false as const, reason: 'no_payers' as const }
  }
  return { ok: true as const, plan: plan.plan, addressed }
}

async function unreachablePayer(
  services: Services,
  snapshot: OrderSnapshot,
  addressed: readonly Readonly<{ destination: string; amount: string }>[],
): Promise<string | undefined> {
  const asset = snapshot.order.terms.targetAsset
  for (const payout of addressed) {
    const open = await services.ledger.canReceive(payout.destination, asset)
    // Someone who paid by conversion may hold no trustline for the asset being returned.
    if (!open) return `${payout.destination} cannot receive ${asset.code}`
  }
  return undefined
}

export async function offerRefund(
  services: Services,
  orderId: string,
  merchantId: string,
): Promise<Outcome<RefundOffer>> {
  const snapshot = await services.store.readSnapshot(orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  if (snapshot.order.merchantId !== merchantId) return fail('forbidden', 'not the merchant')
  if (!snapshot.settlement) return fail('invalid_state', 'nothing has been collected to refund')
  const existing = await services.store.readRefund(orderId)
  if (existing && existing.state !== 'REQUESTED' && existing.state !== 'FAILED') {
    return fail('conflict', `a refund is already ${existing.state}`)
  }
  const built = payouts(snapshot)
  if (!built.ok) return fail('invalid_state', built.reason)
  const blocked = await unreachablePayer(services, snapshot, built.addressed)
  if (blocked) return fail('not_ready', blocked)
  const status = await services.ledger.status(
    snapshot.attempt?.channel ?? services.ledger.channelAddress,
  )
  // A refund is a new authorized transaction the merchant signs. It is never automatic.
  const offer = await services.ledger.buildRefund({
    merchant: snapshot.order.terms.destination,
    asset: snapshot.order.terms.targetAsset,
    payouts: built.addressed,
    memo: `refund/${snapshot.order.bookingRef}`,
    validSeconds: status.ledgerTimeSeconds + refundHoldSeconds,
  })
  await services.store.openRefund(orderId)
  return succeed({ ...offer, total: snapshot.order.terms.targetTotalAmount })
}

export async function submitRefund(
  services: Services,
  orderId: string,
  merchantId: string,
  signedXdr: string,
): Promise<Outcome<RefundResult>> {
  const snapshot = await services.store.readSnapshot(orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  if (snapshot.order.merchantId !== merchantId) return fail('forbidden', 'not the merchant')
  const existing = await services.store.readRefund(orderId)
  if (!existing) return fail('invalid_state', 'no refund was requested')
  if (existing.state === 'CONFIRMED')
    return succeed({ state: 'CONFIRMED', transactionHash: existing.transactionHash })
  if (existing.state === 'SUBMITTED' || existing.state === 'UNKNOWN') {
    return fail('conflict', 'a refund is already in flight')
  }
  const outcome = await services.ledger.submit(signedXdr)
  if (outcome.kind === 'rejected') {
    await services.store.markRefund(orderId, 'FAILED', undefined)
    return fail('invalid_signature', outcome.detail)
  }
  if (outcome.kind === 'unresolved') {
    // Without a hash there is nothing to reconcile against, so the row stays open, not failed.
    await services.store.markRefund(orderId, 'REQUESTED', undefined)
    return fail('ledger_unavailable', outcome.detail)
  }
  if (outcome.kind === 'included_failure') {
    await services.store.markRefund(orderId, 'FAILED', outcome.transactionHash)
    return fail('invalid_state', outcome.detail)
  }
  await services.store.markRefund(orderId, 'SUBMITTED', outcome.transactionHash)
  return confirmRefund(services, snapshot, outcome.transactionHash)
}

async function confirmRefund(
  services: Services,
  snapshot: OrderSnapshot,
  transactionHash: string,
): Promise<Outcome<RefundResult>> {
  const facts = await services.ledger.credits(transactionHash)
  if (!facts) {
    await services.store.markRefund(snapshot.order.id, 'UNKNOWN', transactionHash)
    return succeed({ state: 'UNKNOWN', transactionHash })
  }
  const paid = buildRefund(snapshot.order.terms, snapshot.settlement?.variant)
  const expected = paid.ok ? paid.plan.legs.length : 0
  const credited = facts.credits.filter((credit) => credit.amount !== '0').length
  // Every original payer must be credited before the refund is called complete.
  if (!facts.succeeded || credited < expected) {
    await services.store.markRefund(snapshot.order.id, 'FAILED', transactionHash)
    return fail('invalid_state', 'the refund did not credit every payer')
  }
  await services.store.markRefund(snapshot.order.id, 'CONFIRMED', transactionHash)
  services.notifier.publish(snapshot.order.id, snapshot.order.version + 1)
  return succeed({ state: 'CONFIRMED', transactionHash })
}
