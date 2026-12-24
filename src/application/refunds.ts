import type { AssetRef } from '../domain/asset.ts'
import type { Credit } from '../domain/receipt.ts'
import { buildRefund, sameCredits } from '../domain/refund.ts'
import type {
  LookupOutcome,
  OrderSnapshot,
  RefundBuild,
  RefundRecord,
  Services,
  SubmitOutcome,
} from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'
import { addressBook } from './snapshot.ts'

export type RefundOffer = Readonly<{ bodyHash: string; unsignedXdr: string; total: string }>
export type RefundResult = Readonly<{ state: string; transactionHash: string | undefined }>

const refundHoldSeconds = 600

type Payouts = RefundBuild['payouts']

function payoutsFor(snapshot: OrderSnapshot): Outcome<Payouts> {
  const refund = buildRefund(snapshot.order.terms, snapshot.settlement?.variant)
  if (!refund.ok) return fail('invalid_state', refund.reason)
  const addresses = addressBook(snapshot)
  const payouts: Payouts[number][] = []
  for (const leg of refund.plan.legs) {
    const destination = addresses[leg.payerId]
    if (!destination) return fail('invalid_state', 'no_payers')
    payouts.push({ destination, amount: leg.amount })
  }
  return succeed(payouts)
}

async function unreachablePayer(
  services: Services,
  asset: AssetRef,
  payouts: Payouts,
): Promise<string | undefined> {
  for (const { destination } of payouts) {
    // Someone who paid by conversion may hold no trustline for the asset being returned.
    if (!(await services.ledger.canReceive(destination, asset)))
      return `${destination} cannot receive ${asset.code}`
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
  const payouts = payoutsFor(snapshot)
  if (!payouts.ok) return payouts
  const { targetAsset } = snapshot.order.terms
  const blocked = await unreachablePayer(services, targetAsset, payouts.value)
  if (blocked) return fail('not_ready', blocked)
  const status = await services.ledger.status(
    snapshot.attempt?.channel ?? services.ledger.channelAddress,
  )
  // A refund is a new authorized transaction the merchant signs. It is never automatic.
  const offer = await services.ledger.buildRefund({
    merchant: snapshot.order.terms.destination,
    asset: targetAsset,
    payouts: payouts.value,
    memo: `refund/${snapshot.order.bookingRef}`,
    validSeconds: status.ledgerTimeSeconds + refundHoldSeconds,
  })
  await services.store.openRefund(orderId)
  return succeed({ ...offer, total: snapshot.order.terms.targetTotalAmount })
}

type RefundTarget = Readonly<{ services: Services; orderId: string; expected: readonly Credit[] }>

async function record(
  { services, orderId }: RefundTarget,
  state: 'UNKNOWN' | 'CONFIRMED',
  transactionHash: string,
): Promise<Outcome<RefundResult>> {
  await services.store.markRefund(orderId, state, transactionHash)
  return succeed({ state, transactionHash })
}

async function confirmRefund(
  target: RefundTarget,
  transactionHash: string,
): Promise<Outcome<RefundResult>> {
  const facts = await target.services.ledger.credits(transactionHash)
  // Money that left is never called failed, because a failed refund may be offered again.
  const verified = facts?.succeeded && sameCredits(facts.credits, target.expected)
  return record(target, verified ? 'CONFIRMED' : 'UNKNOWN', transactionHash)
}

async function closeRefund(
  target: RefundTarget,
  transactionHash: string,
  outcome: SubmitOutcome | LookupOutcome,
): Promise<Outcome<RefundResult>> {
  const { store } = target.services
  switch (outcome.kind) {
    case 'settled':
      return confirmRefund(target, transactionHash)
    case 'included_failure':
      await store.markRefund(target.orderId, 'FAILED', transactionHash)
      return fail('invalid_state', outcome.detail)
    case 'rejected':
      await store.markRefund(target.orderId, 'FAILED', transactionHash)
      return fail('invalid_signature', outcome.detail)
    case 'absent':
    case 'unresolved':
      return record(target, 'UNKNOWN', transactionHash)
  }
}

function refundTarget(services: Services, snapshot: OrderSnapshot): Outcome<RefundTarget> {
  const payouts = payoutsFor(snapshot)
  if (!payouts.ok) return payouts
  const asset = snapshot.order.terms.targetAsset
  const expected = payouts.value.map((payout) => ({ ...payout, asset }))
  return succeed({ services, orderId: snapshot.order.id, expected })
}

const inFlight = (refund: RefundRecord | undefined): string | undefined =>
  refund?.state === 'SUBMITTED' || refund?.state === 'UNKNOWN' ? refund.transactionHash : undefined

// Reads the ledger for a refund whose response was lost. It never sends anything.
export async function readBackRefund(
  services: Services,
  snapshot: OrderSnapshot,
): Promise<Outcome<RefundResult> | undefined> {
  const transactionHash = inFlight(snapshot.refund)
  if (!transactionHash) return undefined
  const target = refundTarget(services, snapshot)
  if (!target.ok) return target
  return closeRefund(target.value, transactionHash, await services.ledger.lookup(transactionHash))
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
  const existing = snapshot.refund
  if (!existing) return fail('invalid_state', 'no refund was requested')
  if (existing.state === 'CONFIRMED')
    return succeed({ state: 'CONFIRMED', transactionHash: existing.transactionHash })
  const found = await readBackRefund(services, snapshot)
  if (found) return found
  const target = refundTarget(services, snapshot)
  if (!target.ok) return target

  const verdict = await services.ledger.verifyRefund(signedXdr, snapshot.order.terms.destination)
  if (!verdict.ok) return fail('invalid_signature', verdict.reason)
  if (!sameCredits(verdict.credits, target.value.expected))
    return fail('invalid_signature', 'the refund does not pay the original payers')
  // The hash is stored before the first byte leaves, so a lost response can be read back.
  if (!(await services.store.startRefund(orderId, verdict.bodyHash)))
    return fail('conflict', 'a refund is already in flight')
  return closeRefund(target.value, verdict.bodyHash, await services.ledger.submit(signedXdr))
}
