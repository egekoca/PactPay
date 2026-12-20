import type { AssetRefInput } from '../../contracts/asset.ts'
import type { CreateOrderInput } from '../../contracts/order.ts'
import type { AssetRef } from '../../domain/asset.ts'
import type { OrderTerms, PaymentLeg, PlanTerms } from '../../domain/terms.ts'

// Zod leaves optional keys absent. The domain keeps them present and explicitly undefined so an
// exhaustive comparison never treats a missing issuer as a different shape.
export function toAssetRef(input: AssetRefInput): AssetRef {
  return { network: input.network, code: input.code, issuer: input.issuer }
}

function toLeg(leg: CreateOrderInput['plans'][number]['legs'][number]): PaymentLeg {
  return {
    payerId: leg.payerId,
    sourceAsset: toAssetRef(leg.sourceAsset),
    sourceMaxAmount: leg.sourceMaxAmount,
    targetAmount: leg.targetAmount,
  }
}

function toPlan(plan: CreateOrderInput['plans'][number]): PlanTerms {
  return { variant: plan.variant, legs: plan.legs.map(toLeg) }
}

export function toOrderTerms(input: CreateOrderInput): OrderTerms {
  return {
    destination: input.destination,
    targetAsset: toAssetRef(input.targetAsset),
    targetTotalAmount: input.targetTotalAmount,
    plans: input.plans.map(toPlan),
  }
}
