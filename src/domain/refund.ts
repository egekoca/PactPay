import { parseUnits } from './amount.ts'
import type { AssetRef } from './asset.ts'
import type { OrderTerms, PlanVariant } from './terms.ts'
import { planOf } from './terms.ts'

export type RefundLeg = Readonly<{ payerId: string; amount: string }>
export type RefundPlan = Readonly<{
  asset: AssetRef
  from: string
  legs: readonly RefundLeg[]
  totalUnits: bigint
}>
export type RefundRejection = 'not_settled' | 'unknown_plan' | 'no_payers' | 'wrong_total'
export type RefundCheck =
  Readonly<{ ok: true; plan: RefundPlan }> | Readonly<{ ok: false; reason: RefundRejection }>

// A refund returns the target asset to the people who actually paid the settled plan, never to
// the full participant list and never to a payer of the plan that did not settle.
export function buildRefund(
  terms: OrderTerms,
  settledVariant: PlanVariant | undefined,
): RefundCheck {
  if (!settledVariant) return { ok: false, reason: 'not_settled' }
  const plan = planOf(terms, settledVariant)
  if (!plan) return { ok: false, reason: 'unknown_plan' }
  if (plan.legs.length === 0) return { ok: false, reason: 'no_payers' }
  const legs = plan.legs.map((leg) => ({ payerId: leg.payerId, amount: leg.targetAmount }))
  const totalUnits = legs.reduce((sum, leg) => sum + parseUnits(leg.amount), 0n)
  if (totalUnits !== parseUnits(terms.targetTotalAmount)) {
    return { ok: false, reason: 'wrong_total' }
  }
  return {
    ok: true,
    plan: { asset: terms.targetAsset, from: terms.destination, legs, totalUnits },
  }
}
