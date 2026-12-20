import type {
  ApprovalRecord,
  AttemptRecord,
  InviteRecord,
  OrderRecord,
  ParticipantRecord,
  PlanRecord,
  PublishJob,
  RefundRecord,
  SettlementRecord,
} from '../../application/ports.ts'
import { formatUnits } from '../../domain/amount.ts'
import type { StellarNetwork } from '../../domain/asset.ts'
import type { AttemptStage, OrderStatus } from '../../domain/lifecycle.ts'
import type { OrderTerms, PaymentLeg, PlanVariant } from '../../domain/terms.ts'
import type { SqlRow } from './sql.ts'

const text = (value: unknown): string => (typeof value === 'string' ? value : String(value ?? ''))
const maybeText = (value: unknown): string | undefined =>
  value === null || value === undefined ? undefined : text(value)
const count = (value: unknown): number => Number(value ?? 0)

export function toOrder(row: SqlRow): OrderRecord {
  return {
    id: text(row.id),
    merchantId: text(row.merchant_id),
    bookingRef: text(row.booking_ref),
    terms: row.terms as OrderTerms,
    status: text(row.status) as OrderStatus,
    version: count(row.version),
    primaryHoldSeconds: count(row.primary_hold_seconds),
    backupHoldSeconds: count(row.backup_hold_seconds),
    releasedVariant: maybeText(row.released_variant) as PlanVariant | undefined,
    inventoryHeld: row.inventory_held === true,
  }
}

export function toParticipant(row: SqlRow): ParticipantRecord {
  return {
    orderId: text(row.order_id),
    participantId: text(row.participant_id),
    displayName: text(row.display_name),
    address: maybeText(row.address),
  }
}

export function toInvite(row: SqlRow): InviteRecord {
  return {
    orderId: text(row.order_id),
    participantId: text(row.participant_id),
    codeDigest: text(row.code_digest),
    redeemedAtSeconds:
      row.redeemed_at_seconds === null || row.redeemed_at_seconds === undefined
        ? undefined
        : count(row.redeemed_at_seconds),
  }
}

export function toAttempt(row: SqlRow): AttemptRecord {
  return {
    id: text(row.id),
    orderId: text(row.order_id),
    revision: count(row.revision),
    network: text(row.network) as StellarNetwork,
    channel: text(row.channel),
    sequence: text(row.tx_seq),
    windows: {
      primaryStartSeconds: count(row.start_a),
      primaryEndSeconds: count(row.end_a),
      backupStartSeconds: count(row.start_b),
      backupEndSeconds: count(row.end_b),
    },
    stage: text(row.stage) as AttemptStage,
    expectedHash: maybeText(row.expected_hash),
  }
}

export function toPlan(row: SqlRow): PlanRecord {
  return {
    attemptId: text(row.attempt_id),
    variant: text(row.variant) as PlanVariant,
    bodyHash: text(row.body_hash),
    unsignedXdr: text(row.unsigned_xdr),
    quoteUntilSeconds:
      row.quote_until === null || row.quote_until === undefined
        ? undefined
        : count(row.quote_until),
    legs: row.legs as readonly PaymentLeg[],
    references: (row.refs ?? {}) as Readonly<Record<string, string>>,
  }
}

export function toApproval(row: SqlRow): ApprovalRecord {
  return {
    attemptId: text(row.attempt_id),
    variant: text(row.variant) as PlanVariant,
    bodyHash: text(row.body_hash),
    participantId: text(row.participant_id),
    signerAddress: text(row.signer),
    signatureBase64: Buffer.from(row.signature_ciphertext as Uint8Array).toString('utf8'),
  }
}

export function toSettlement(row: SqlRow): SettlementRecord {
  return {
    orderId: text(row.order_id),
    attemptId: text(row.attempt_id),
    variant: text(row.variant) as PlanVariant,
    transactionHash: text(row.tx_hash),
    ledgerSequence: count(row.ledger),
    creditedAmount: formatUnits(BigInt(text(row.credited_units))),
  }
}

export function toRefund(row: SqlRow): RefundRecord {
  return {
    orderId: text(row.order_id),
    state: text(row.state) as RefundRecord['state'],
    transactionHash: maybeText(row.tx_hash),
  }
}

export function toPublishJob(row: SqlRow): PublishJob {
  return {
    attemptId: text(row.attempt_id),
    orderId: text(row.order_id),
    variant: text(row.variant) as PlanVariant,
    dedupeKey: text(row.dedupe_key),
  }
}
