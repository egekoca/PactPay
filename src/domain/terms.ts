import { parseUnits, sumUnits } from './amount.ts'
import { type AssetRef, isAccountId, isWellFormedAsset, sameAsset } from './asset.ts'

export type PlanVariant = 'A' | 'B'
export type PaymentLeg = Readonly<{
  payerId: string
  sourceAsset: AssetRef
  sourceMaxAmount: string | undefined
  targetAmount: string
}>
export type PlanTerms = Readonly<{ variant: PlanVariant; legs: readonly PaymentLeg[] }>
export type OrderTerms = Readonly<{
  destination: string
  targetAsset: AssetRef
  targetTotalAmount: string
  plans: readonly PlanTerms[]
}>

export type TermsRejection =
  | 'destination'
  | 'target_asset'
  | 'total_amount'
  | 'leg_amount'
  | 'leg_source'
  | 'duplicate_payer'
  | 'plan_total'
  | 'plan_variants'
export type TermsCheck =
  Readonly<{ ok: true; targetTotalUnits: bigint }> | Readonly<{ ok: false; reason: TermsRejection }>

const reject = (reason: TermsRejection): TermsCheck => ({ ok: false, reason })

function amountUnits(value: string): bigint | undefined {
  try {
    return parseUnits(value)
  } catch {
    return undefined
  }
}

function legRejection(leg: PaymentLeg, target: AssetRef): TermsRejection | undefined {
  if (amountUnits(leg.targetAmount) === undefined) return 'leg_amount'
  if (!isWellFormedAsset(leg.sourceAsset)) return 'leg_source'
  if (leg.sourceAsset.network !== target.network) return 'leg_source'
  const converts = !sameAsset(leg.sourceAsset, target)
  if (converts && amountUnits(leg.sourceMaxAmount ?? '') === undefined) return 'leg_source'
  if (!converts && leg.sourceMaxAmount !== undefined) return 'leg_source'
  return undefined
}

function planRejection(
  plan: PlanTerms,
  target: AssetRef,
  totalUnits: bigint,
): TermsRejection | undefined {
  if (plan.legs.length === 0) return 'plan_total'
  const payers = new Set(plan.legs.map((leg) => leg.payerId))
  if (payers.size !== plan.legs.length) return 'duplicate_payer'
  for (const leg of plan.legs) {
    const rejection = legRejection(leg, target)
    if (rejection) return rejection
  }
  // PAY01: every variant must deliver the identical target total, or one plan silently underpays.
  if (sumUnits(plan.legs.map((leg) => leg.targetAmount)) !== totalUnits) return 'plan_total'
  return undefined
}

function variantRejection(plans: readonly PlanTerms[]): TermsRejection | undefined {
  const variants = plans.map((plan) => plan.variant)
  if (!variants.includes('A')) return 'plan_variants'
  if (new Set(variants).size !== variants.length) return 'plan_variants'
  if (variants.length > 2) return 'plan_variants'
  return undefined
}

export function checkTerms(terms: OrderTerms): TermsCheck {
  if (!isAccountId(terms.destination)) return reject('destination')
  if (!isWellFormedAsset(terms.targetAsset)) return reject('target_asset')
  const totalUnits = amountUnits(terms.targetTotalAmount)
  if (totalUnits === undefined) return reject('total_amount')
  const variants = variantRejection(terms.plans)
  if (variants) return reject(variants)
  for (const plan of terms.plans) {
    const rejection = planRejection(plan, terms.targetAsset, totalUnits)
    if (rejection) return reject(rejection)
  }
  return { ok: true, targetTotalUnits: totalUnits }
}

export function planOf(terms: OrderTerms, variant: PlanVariant): PlanTerms | undefined {
  return terms.plans.find((plan) => plan.variant === variant)
}

export function payerShare(plan: PlanTerms, payerId: string): PaymentLeg | undefined {
  return plan.legs.find((leg) => leg.payerId === payerId)
}

export function planPayers(plan: PlanTerms): readonly string[] {
  return plan.legs.map((leg) => leg.payerId)
}
