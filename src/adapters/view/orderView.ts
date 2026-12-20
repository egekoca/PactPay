import type { OrderSnapshot } from '../../application/ports.ts'
import type { LegView, OrderView, PlanView, ReceiptView } from '../../contracts/view.ts'
import { formatUnits } from '../../domain/amount.ts'
import { assetLabel, sameAsset } from '../../domain/asset.ts'
import type { PlanTerms, PlanVariant } from '../../domain/terms.ts'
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
  const record = snapshot.plans.find((entry) => entry.variant === plan.variant)
  const windows = snapshot.attempt?.windows
  const signedBy = snapshot.approvals
    .filter((entry) => entry.variant === plan.variant && entry.bodyHash === record?.bodyHash)
    .map((entry) => entry.participantId)
  const primary = plan.variant === 'A'
  const reference = viewerId === undefined ? undefined : record?.references[viewerId]
  return {
    variant: plan.variant,
    legs: legViews(plan, snapshot),
    ...(reference ? { referenceAmount: reference } : {}),
    startSeconds: (primary ? windows?.primaryStartSeconds : windows?.backupStartSeconds) ?? 0,
    endSeconds: (primary ? windows?.primaryEndSeconds : windows?.backupEndSeconds) ?? 0,
    ...(record ? { bodyHash: record.bodyHash } : {}),
    signedBy,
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
    destination: snapshot.order.terms.destination,
    assetLabel: assetLabel(snapshot.order.terms.targetAsset),
    creditedAmount: settlement.creditedAmount,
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
    backupReleased: order.releasedVariant === 'B',
    ...(viewerId ? { viewerId } : {}),
    viewerRole: viewer.role,
  }
}

export function signatureCount(view: OrderView, variant: PlanVariant): number {
  return view.plans.find((plan) => plan.variant === variant)?.signedBy.length ?? 0
}
