import type {
  ApprovalRecord,
  AttemptRecord,
  InviteRecord,
  OrderRecord,
  ParticipantRecord,
  PlanRecord,
  PublishJob,
  RecordedSettlement,
  RefundRecord,
} from '../../application/ports.ts'
import { networkSchema } from '../../contracts/asset.ts'
import { planVariantSchema } from '../../contracts/order.ts'
import { attemptStageSchema, orderStatusSchema, refundStateSchema } from '../../contracts/view.ts'
import { formatUnits } from '../../domain/amount.ts'
import type { OrderTerms, PaymentLeg } from '../../domain/terms.ts'
import type { SqlRow } from './sql.ts'

const text = (value: unknown): string => (typeof value === 'string' ? value : String(value ?? ''))
const maybeText = (value: unknown): string | undefined =>
  value === null || value === undefined ? undefined : text(value)
const seconds = (value: unknown): number =>
  Math.floor(new Date(value instanceof Date ? value : text(value)).getTime() / 1000)
const count = (value: unknown): number => Number(value ?? 0)
const maybeCount = (value: unknown): number | undefined =>
  value === null || value === undefined ? undefined : count(value)

// JSON columns hold values this server validated before writing them, so they are read back as is.
export function toOrder(row: SqlRow): OrderRecord {
  return {
    id: text(row.id),
    merchantId: text(row.merchant_id),
    bookingRef: text(row.booking_ref),
    terms: row.terms as OrderTerms,
    status: orderStatusSchema.parse(row.status),
    version: count(row.version),
    primaryHoldSeconds: count(row.primary_hold_seconds),
    backupHoldSeconds: count(row.backup_hold_seconds),
    releasedVariant: planVariantSchema.optional().parse(row.released_variant ?? undefined),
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
    redeemedAtSeconds: maybeCount(row.redeemed_at_seconds),
  }
}

export function toAttempt(row: SqlRow): AttemptRecord {
  return {
    id: text(row.id),
    orderId: text(row.order_id),
    revision: count(row.revision),
    network: networkSchema.parse(row.network),
    channel: text(row.channel),
    sequence: text(row.tx_seq),
    windows: {
      primaryStartSeconds: count(row.start_a),
      primaryEndSeconds: count(row.end_a),
      backupStartSeconds: count(row.start_b),
      backupEndSeconds: count(row.end_b),
    },
    stage: attemptStageSchema.parse(row.stage),
    expectedHash: maybeText(row.expected_hash),
  }
}

export function toPlan(row: SqlRow): PlanRecord {
  return {
    attemptId: text(row.attempt_id),
    variant: planVariantSchema.parse(row.variant),
    bodyHash: text(row.body_hash),
    unsignedXdr: text(row.unsigned_xdr),
    quoteUntilSeconds: maybeCount(row.quote_until),
    legs: row.legs as readonly PaymentLeg[],
    references: (row.refs ?? {}) as Readonly<Record<string, string>>,
  }
}

export function toApproval(row: SqlRow): ApprovalRecord {
  return {
    attemptId: text(row.attempt_id),
    variant: planVariantSchema.parse(row.variant),
    bodyHash: text(row.body_hash),
    participantId: text(row.participant_id),
    signerAddress: text(row.signer),
    signatureBase64: Buffer.from(row.signature_ciphertext as Uint8Array).toString('utf8'),
  }
}

export function toSettlement(row: SqlRow): RecordedSettlement {
  return {
    orderId: text(row.order_id),
    attemptId: text(row.attempt_id),
    variant: planVariantSchema.parse(row.variant),
    transactionHash: text(row.tx_hash),
    ledgerSequence: count(row.ledger),
    creditedAmount: formatUnits(BigInt(text(row.credited_units))),
    confirmedAtSeconds: seconds(row.confirmed_at),
  }
}

export function toRefund(row: SqlRow): RefundRecord {
  return {
    orderId: text(row.order_id),
    state: refundStateSchema.parse(row.state),
    transactionHash: maybeText(row.tx_hash),
  }
}

export function toPublishJob(row: SqlRow): PublishJob {
  return {
    attemptId: text(row.attempt_id),
    orderId: text(row.order_id),
    variant: planVariantSchema.parse(row.variant),
    dedupeKey: text(row.dedupe_key),
  }
}
