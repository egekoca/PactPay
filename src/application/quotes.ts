import { sameAsset } from '../domain/asset.ts'
import { quoteAccepted } from '../domain/quote.ts'
import type { OrderTerms, PaymentLeg, PlanTerms } from '../domain/terms.ts'
import type { Services } from './ports.ts'
import type { AddressBook } from './snapshot.ts'

export type LegQuote = Readonly<{
  payerId: string
  referenceAmount: string | undefined
  accepted: boolean
  detail: string
}>
export type PlanQuote = Readonly<{ ok: boolean; legs: readonly LegQuote[]; detail: string }>

// Without a trustworthy reference the conversion is refused rather than signed blind.
async function quoteLeg(
  services: Services,
  terms: OrderTerms,
  leg: PaymentLeg,
  sourceAddress: string | undefined,
): Promise<LegQuote> {
  const { payerId, sourceMaxAmount } = leg
  const refuse = (detail: string): LegQuote => ({
    payerId,
    referenceAmount: undefined,
    accepted: false,
    detail,
  })
  if (sourceMaxAmount === undefined) return refuse('missing cap')
  if (!sourceAddress) return refuse('no address')
  const reading = await services.ledger.quote({
    sourceAsset: leg.sourceAsset,
    targetAsset: terms.targetAsset,
    targetAmount: leg.targetAmount,
    sourceAddress,
  })
  if (reading.kind === 'unavailable') return refuse(reading.detail)
  const accepted = quoteAccepted(
    sourceMaxAmount,
    reading.sourceAmount,
    services.policy.quoteToleranceBps,
  )
  return {
    payerId,
    referenceAmount: reading.sourceAmount,
    accepted,
    detail: accepted ? 'within band' : 'outside band',
  }
}

export async function readPlanQuote(
  services: Services,
  terms: OrderTerms,
  plan: PlanTerms,
  addresses: AddressBook,
): Promise<PlanQuote> {
  const converting = plan.legs.filter((leg) => !sameAsset(leg.sourceAsset, terms.targetAsset))
  if (converting.length === 0) return { ok: true, legs: [], detail: 'no conversion' }
  const legs = await Promise.all(
    converting.map((leg) => quoteLeg(services, terms, leg, addresses[leg.payerId])),
  )
  const refused = legs.find((leg) => !leg.accepted)
  return {
    ok: refused === undefined,
    legs,
    detail: refused ? `${refused.payerId}:${refused.detail}` : 'within band',
  }
}
