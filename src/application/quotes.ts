import { sameAsset } from '../domain/asset.ts'
import { quoteAccepted } from '../domain/quote.ts'
import type { OrderTerms, PaymentLeg, PlanTerms } from '../domain/terms.ts'
import type { QuoteReading, Services } from './ports.ts'

export type LegQuote = Readonly<{
  payerId: string
  sourceLabelAmount: string | undefined
  referenceAmount: string | undefined
  accepted: boolean
  detail: string
}>
export type PlanQuote = Readonly<{ ok: boolean; legs: readonly LegQuote[]; detail: string }>

const converting = (leg: PaymentLeg, terms: OrderTerms) =>
  !sameAsset(leg.sourceAsset, terms.targetAsset)

function judge(leg: PaymentLeg, reading: QuoteReading, toleranceBps: number): LegQuote {
  const cap = leg.sourceMaxAmount
  if (cap === undefined) {
    return {
      payerId: leg.payerId,
      sourceLabelAmount: undefined,
      referenceAmount: undefined,
      accepted: false,
      detail: 'missing cap',
    }
  }
  // Without a trustworthy reference the conversion is refused rather than signed blind.
  if (reading.kind === 'unavailable') {
    return {
      payerId: leg.payerId,
      sourceLabelAmount: cap,
      referenceAmount: undefined,
      accepted: false,
      detail: reading.detail,
    }
  }
  const accepted = quoteAccepted(cap, reading.sourceAmount, toleranceBps)
  return {
    payerId: leg.payerId,
    sourceLabelAmount: cap,
    referenceAmount: reading.sourceAmount,
    accepted,
    detail: accepted ? 'within band' : 'outside band',
  }
}

export async function readPlanQuote(
  services: Services,
  terms: OrderTerms,
  plan: PlanTerms,
  addresses: Readonly<Record<string, string>>,
): Promise<PlanQuote> {
  const legs = plan.legs.filter((leg) => converting(leg, terms))
  if (legs.length === 0) return { ok: true, legs: [], detail: 'no conversion' }
  const judged = await Promise.all(
    legs.map(async (leg) => {
      const sourceAddress = addresses[leg.payerId]
      if (!sourceAddress) {
        return judge(
          leg,
          { kind: 'unavailable', detail: 'no address' },
          services.policy.quoteToleranceBps,
        )
      }
      const reading = await services.ledger.quote({
        sourceAsset: leg.sourceAsset,
        targetAsset: terms.targetAsset,
        targetAmount: leg.targetAmount,
        sourceAddress,
      })
      return judge(leg, reading, services.policy.quoteToleranceBps)
    }),
  )
  const refused = judged.find((entry) => !entry.accepted)
  return {
    ok: refused === undefined,
    legs: judged,
    detail: refused ? `${refused.payerId}:${refused.detail}` : 'within band',
  }
}
