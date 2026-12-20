import type { Context, NetworkFact, PlanFacts } from '../domain/decision.ts'
import {
  checkTerms,
  type PlanTerms,
  type PlanVariant,
  planOf,
  planPayers,
} from '../domain/terms.ts'
import type { OrderSnapshot, PlanRecord, Readiness, Services } from './ports.ts'

const emptyFacts: PlanFacts = {
  termsMatch: false,
  signedByAllPayers: false,
  quoteValid: false,
  spendable: false,
  recipientsReady: false,
}

export function networkFact(snapshot: OrderSnapshot): NetworkFact {
  if (snapshot.settlement || snapshot.order.status === 'PAID') return 'paid'
  const stage = snapshot.attempt?.stage
  if (stage === 'SUBMITTED' || stage === 'UNKNOWN') return 'unresolved'
  if (stage === 'FAILED') return 'included_failure'
  return 'unused'
}

export function fullySigned(snapshot: OrderSnapshot, plan: PlanTerms, record: PlanRecord): boolean {
  const signers = new Set(
    snapshot.approvals
      .filter((entry) => entry.variant === plan.variant && entry.bodyHash === record.bodyHash)
      .map((entry) => entry.participantId),
  )
  return planPayers(plan).every((payerId) => signers.has(payerId))
}

function planFacts(
  snapshot: OrderSnapshot,
  variant: PlanVariant,
  ledgerTime: number,
  readiness: Readiness,
): PlanFacts {
  const plan = planOf(snapshot.order.terms, variant)
  const record = snapshot.plans.find((entry) => entry.variant === variant)
  if (!plan || !record) return emptyFacts
  const quoteValid =
    record.quoteUntilSeconds === undefined || ledgerTime <= record.quoteUntilSeconds
  return {
    termsMatch: checkTerms(snapshot.order.terms).ok,
    signedByAllPayers: fullySigned(snapshot, plan, record),
    quoteValid,
    spendable: readiness.spendable,
    recipientsReady: readiness.recipientsReady,
  }
}

async function probe(
  services: Services,
  snapshot: OrderSnapshot,
  variant: PlanVariant,
): Promise<Readiness> {
  const plan = planOf(snapshot.order.terms, variant)
  if (!plan) return { spendable: false, recipientsReady: false }
  const addresses: Record<string, string> = {}
  for (const participant of snapshot.participants) {
    if (participant.address) addresses[participant.participantId] = participant.address
  }
  return services.ledger.readiness({
    destination: snapshot.order.terms.destination,
    targetAsset: snapshot.order.terms.targetAsset,
    legs: plan.legs,
    addresses,
  })
}

export async function assembleContext(
  services: Services,
  snapshot: OrderSnapshot,
): Promise<Context | undefined> {
  const attempt = snapshot.attempt
  if (!attempt) return undefined
  const status = await services.ledger.status()
  const ledgerTime = status.ledgerTimeSeconds
  const [readyA, readyB] = await Promise.all([
    probe(services, snapshot, 'A'),
    probe(services, snapshot, 'B'),
  ])
  return {
    fact: networkFact(snapshot),
    cancelled: snapshot.order.status === 'CANCELLED',
    ledgerTime,
    primaryEnd: attempt.windows.primaryEndSeconds,
    backupEnd: attempt.windows.backupEndSeconds,
    ledgerFresh: status.ledgerFresh,
    // The frozen body is only spendable while the channel still sits one step below its sequence.
    sourceSequenceMatches: BigInt(attempt.sequence) === BigInt(status.channelSequence) + 1n,
    backupEnabled: planOf(snapshot.order.terms, 'B') !== undefined,
    backupReleasedByMerchant: snapshot.order.releasedVariant === 'B',
    inventoryHeld: snapshot.order.inventoryHeld,
    A: planFacts(snapshot, 'A', ledgerTime, readyA),
    B: planFacts(snapshot, 'B', ledgerTime, readyB),
  }
}
