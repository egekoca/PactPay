import { parseUnits } from './amount.ts'
import { type AssetRef, sameAsset } from './asset.ts'
import type { OrderTerms, PlanVariant } from './terms.ts'

export type LedgerCredit = Readonly<{ destination: string; asset: AssetRef; amount: string }>
export type SettlementFacts = Readonly<{
  network: AssetRef['network']
  variant: PlanVariant
  succeeded: boolean
  transactionHash: string
  ledgerSequence: number
  credits: readonly LedgerCredit[]
}>
export type ReceiptRejection =
  'not_successful' | 'wrong_network' | 'no_credit' | 'wrong_total' | 'bad_hash'
export type Credit = Readonly<{ destination: string; asset: AssetRef; amount: string }>
export type ReceiptCheck =
  | Readonly<{ ok: true; creditedUnits: bigint; transactionHash: string; ledgerSequence: number }>
  | Readonly<{ ok: false; reason: ReceiptRejection }>

const hashPattern = /^[0-9a-f]{64}$/

function creditedUnits(terms: OrderTerms, facts: SettlementFacts): bigint {
  let total = 0n
  for (const credit of facts.credits) {
    if (credit.destination !== terms.destination) continue
    if (!sameAsset(credit.asset, terms.targetAsset)) continue
    total += parseUnits(credit.amount)
  }
  return total
}

// PAY06: inclusion in a ledger is not payment. Only the exact credit to the merchant address in
// the agreed asset closes an order, and the network fee is never part of that credit.
export function verifySettlement(terms: OrderTerms, facts: SettlementFacts): ReceiptCheck {
  if (!hashPattern.test(facts.transactionHash)) return { ok: false, reason: 'bad_hash' }
  if (!facts.succeeded) return { ok: false, reason: 'not_successful' }
  if (facts.network !== terms.targetAsset.network) return { ok: false, reason: 'wrong_network' }
  if (!Number.isSafeInteger(facts.ledgerSequence) || facts.ledgerSequence <= 0) {
    return { ok: false, reason: 'not_successful' }
  }
  const credited = creditedUnits(terms, facts)
  if (credited === 0n) return { ok: false, reason: 'no_credit' }
  if (credited !== parseUnits(terms.targetTotalAmount)) return { ok: false, reason: 'wrong_total' }
  return {
    ok: true,
    creditedUnits: credited,
    transactionHash: facts.transactionHash,
    ledgerSequence: facts.ledgerSequence,
  }
}
