import type { OrderSnapshot } from '../../application/ports.ts'
import { approvalsOf, planRecordOf } from '../../application/snapshot.ts'
import type { LegView, OrderView, PlanView, ReceiptView, RefundView } from '../../contracts/view.ts'
import { formatUnits } from '../../domain/amount.ts'
import { assetLabel, sameAsset } from '../../domain/asset.ts'
import type { PlanTerms } from '../../domain/terms.ts'
import { explorerUrl, type StellarConfig } from '../stellar/config.ts'

export type Viewer =
  | Readonly<{ role: 'merchant' }>
  | Readonly<{ role: 'participant'; participantId: string }>
  | Readonly<{ role: 'observer' }>

function legViews(plan: PlanTerms, snapshot: OrderSnapshot): LegView[] {
  const target = snapshot.order.terms.targetAsset
  return plan.legs.map((leg) => ({
    payerId: leg.payerId,
    targetAmount: leg.targetAmount,
    sourceLabel: assetLabel(leg.sourceAsset),
    ...(leg.sourceMaxAmount === undefined ? {} : { sourceMaxAmount: leg.sourceMaxAmount }),
    converts: !sameAsset(leg.sourceAsset, target),
  }))
}

function planView(
  plan: PlanTerms,
  snapshot: OrderSnapshot,
  viewerId: string | undefined,
): PlanView {
  const record = planRecordOf(snapshot, plan.variant)
  const windows = snapshot.attempt?.windows
  const approvals = record ? approvalsOf(snapshot, record) : []
  const primary = plan.variant === 'A'
  const reference = viewerId === undefined ? undefined : record?.references[viewerId]
  return {
    variant: plan.variant,
    legs: legViews(plan, snapshot),
    ...(reference ? { referenceAmount: reference } : {}),
    startSeconds: (primary ? windows?.primaryStartSeconds : windows?.backupStartSeconds) ?? 0,
    endSeconds: (primary ? windows?.primaryEndSeconds : windows?.backupEndSeconds) ?? 0,
    ...(record ? { bodyHash: record.bodyHash } : {}),
    signedBy: approvals.map((approval) => approval.participantId),
    requiredPayers: plan.legs.map((leg) => leg.payerId),
    open: record !== undefined && snapshot.attempt?.stage === 'COLLECTING',
  }
}

function receiptView(snapshot: OrderSnapshot, config: StellarConfig): ReceiptView | undefined {
  const settlement = snapshot.settlement
  if (!settlement) return undefined
  const url = explorerUrl(config, settlement.transactionHash)
  return {
    variant: settlement.variant,
    network: config.network,
    transactionHash: settlement.transactionHash,
    ledgerSequence: settlement.ledgerSequence,
    confirmedAtSeconds: settlement.confirmedAtSeconds,
    destination: snapshot.order.terms.destination,
    assetLabel: assetLabel(snapshot.order.terms.targetAsset),
    creditedAmount: settlement.creditedAmount,
    ...(url ? { explorerUrl: url } : {}),
  }
}

function refundView(snapshot: OrderSnapshot, config: StellarConfig): RefundView | undefined {
  if (!snapshot.refund) return undefined
  const { state, transactionHash } = snapshot.refund
  const url = transactionHash && explorerUrl(config, transactionHash)
  return {
    state,
    ...(transactionHash ? { transactionHash } : {}),
    ...(url ? { explorerUrl: url } : {}),
  }
}

// Participants see every address that will appear on the ledger anyway, and never a signature,
// an invite code or another participant's session.
export function buildOrderView(
  snapshot: OrderSnapshot,
  viewer: Viewer,
  config: StellarConfig,
): OrderView {
  const { order, attempt } = snapshot
  const viewerId = viewer.role === 'participant' ? viewer.participantId : undefined
  const receipt = receiptView(snapshot, config)
  const refund = refundView(snapshot, config)
  return {
    id: order.id,
    bookingRef: order.bookingRef,
    version: order.version,
    status: order.status,
    network: config.network,
    destination: order.terms.destination,
    targetAssetLabel: assetLabel(order.terms.targetAsset),
    targetTotalAmount: order.terms.targetTotalAmount,
    settledAmount: receipt ? receipt.creditedAmount : formatUnits(0n),
    ...(attempt
      ? { stage: attempt.stage, channel: attempt.channel, sequence: attempt.sequence }
      : {}),
    participants: snapshot.participants.map((participant) => ({
      id: participant.participantId,
      displayName: participant.displayName,
      ...(participant.address ? { address: participant.address } : {}),
    })),
    plans: order.terms.plans.map((plan) => planView(plan, snapshot, viewerId)),
    ...(receipt ? { receipt } : {}),
    ...(refund ? { refund } : {}),
    backupReleased: order.releasedVariant === 'B',
    ...(viewerId ? { viewerId } : {}),
    viewerRole: viewer.role,
  }
}
