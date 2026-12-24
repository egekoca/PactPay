import type { Context, NetworkFact, PlanFacts } from '../domain/decision.ts'
import {
  checkTerms,
  type PlanTerms,
  type PlanVariant,
  planOf,
  planPayers,
} from '../domain/terms.ts'
import type { OrderSnapshot, PlanRecord, Services } from './ports.ts'
import { readPlanQuote } from './quotes.ts'
import { addressBook, approvalsOf, planRecordOf } from './snapshot.ts'

const emptyFacts: PlanFacts = {
  termsMatch: false,
  signedByAllPayers: false,
  quoteValid: false,
  spendable: false,
  recipientsReady: false,
}

function networkFact(snapshot: OrderSnapshot): NetworkFact {
  if (snapshot.settlement || snapshot.order.status === 'PAID') return 'paid'
  const stage = snapshot.attempt?.stage
  if (stage === 'SUBMITTED' || stage === 'UNKNOWN') return 'unresolved'
  if (stage === 'FAILED') return 'included_failure'
  return 'unused'
}

function fullySigned(snapshot: OrderSnapshot, plan: PlanTerms, record: PlanRecord): boolean {
  const signers = new Set(approvalsOf(snapshot, record).map((entry) => entry.participantId))
  return planPayers(plan).every((payerId) => signers.has(payerId))
}

async function planFacts(
  services: Services,
  snapshot: OrderSnapshot,
  variant: PlanVariant,
  ledgerTime: number,
): Promise<PlanFacts> {
  const { terms } = snapshot.order
  const plan = planOf(terms, variant)
  const record = planRecordOf(snapshot, variant)
  if (!plan || !record) return emptyFacts
  const addresses = addressBook(snapshot)
  const [readiness, quote] = await Promise.all([
    services.ledger.readiness({
      destination: terms.destination,
      targetAsset: terms.targetAsset,
      legs: plan.legs,
      addresses,
    }),
    readPlanQuote(services, terms, plan, addresses),
  ])
  const fresh = record.quoteUntilSeconds === undefined || ledgerTime <= record.quoteUntilSeconds
  return {
    termsMatch: checkTerms(terms).ok,
    signedByAllPayers: fullySigned(snapshot, plan, record),
    // The offer must still be inside its own window and still agree with a live reference.
    quoteValid: fresh && quote.ok,
    spendable: readiness.spendable,
    recipientsReady: readiness.recipientsReady,
  }
}

export async function assembleContext(
  services: Services,
  snapshot: OrderSnapshot,
): Promise<Context | undefined> {
  const attempt = snapshot.attempt
  if (!attempt) return undefined
  const status = await services.ledger.status(attempt.channel)
  const ledgerTime = status.ledgerTimeSeconds
  const [primaryFacts, backupFacts] = await Promise.all([
    planFacts(services, snapshot, 'A', ledgerTime),
    planFacts(services, snapshot, 'B', ledgerTime),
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
    A: primaryFacts,
    B: backupFacts,
  }
}
