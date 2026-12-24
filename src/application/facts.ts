import type { Context, NetworkFact, PlanFacts } from '../domain/decision.ts'
import {
  checkTerms,
  type PlanTerms,
  type PlanVariant,
  planOf,
  planPayers,
} from '../domain/terms.ts'
import type { OrderSnapshot, PlanRecord, Readiness, Services } from './ports.ts'
import { readPlanQuote } from './quotes.ts'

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
  quoteWithinBand: boolean,
): PlanFacts {
  const plan = planOf(snapshot.order.terms, variant)
  const record = snapshot.plans.find((entry) => entry.variant === variant)
  if (!plan || !record) return emptyFacts
  const fresh = record.quoteUntilSeconds === undefined || ledgerTime <= record.quoteUntilSeconds
  return {
    termsMatch: checkTerms(snapshot.order.terms).ok,
    signedByAllPayers: fullySigned(snapshot, plan, record),
    // The offer must still be inside its own window and still agree with a live reference.
    quoteValid: fresh && quoteWithinBand,
    spendable: readiness.spendable,
    recipientsReady: readiness.recipientsReady,
  }
}

function addressBookOf(snapshot: OrderSnapshot): Readonly<Record<string, string>> {
  const addresses: Record<string, string> = {}
  for (const participant of snapshot.participants) {
    if (participant.address) addresses[participant.participantId] = participant.address
  }
  return addresses
}

async function quoteBand(
  services: Services,
  snapshot: OrderSnapshot,
  variant: PlanVariant,
): Promise<boolean> {
  const plan = planOf(snapshot.order.terms, variant)
  if (!plan) return false
  const reading = await readPlanQuote(services, snapshot.order.terms, plan, addressBookOf(snapshot))
  return reading.ok
}

async function probe(
  services: Services,
  snapshot: OrderSnapshot,
  variant: PlanVariant,
): Promise<Readiness> {
  const plan = planOf(snapshot.order.terms, variant)
  if (!plan) return { spendable: false, recipientsReady: false }
  return services.ledger.readiness({
    destination: snapshot.order.terms.destination,
    targetAsset: snapshot.order.terms.targetAsset,
    legs: plan.legs,
    addresses: addressBookOf(snapshot),
  })
}

export async function assembleContext(
  services: Services,
  snapshot: OrderSnapshot,
): Promise<Context | undefined> {
  const attempt = snapshot.attempt
  if (!attempt) return undefined
  const status = await services.ledger.status(attempt.channel)
  const ledgerTime = status.ledgerTimeSeconds
  const [readyA, readyB, bandA, bandB] = await Promise.all([
    probe(services, snapshot, 'A'),
    probe(services, snapshot, 'B'),
    quoteBand(services, snapshot, 'A'),
    quoteBand(services, snapshot, 'B'),
  ])
  return {
    fact: networkFact(snapshot),
    cancelled: snapshot.order.status === 'CANCELLED',
    ledgerTime,
    primaryEnd: attempt.windows.primaryEndSeconds,
    backupEnd: attempt.windows.backupEndSeconds,
    ledgerFresh: status.ledgerFresh,
    // The frozen body is only spendable while the channel still sits one step below its sequence.
    sourceSequenceMatches:
      status.channelSequence !== undefined &&
      BigInt(attempt.sequence) === BigInt(status.channelSequence) + 1n,
    backupEnabled: planOf(snapshot.order.terms, 'B') !== undefined,
    backupReleasedByMerchant: snapshot.order.releasedVariant === 'B',
    inventoryHeld: snapshot.order.inventoryHeld,
    A: planFacts(snapshot, 'A', ledgerTime, readyA, bandA),
    B: planFacts(snapshot, 'B', ledgerTime, readyB, bandB),
  }
}
