import type { PlanVariant } from '../domain/terms.ts'
import type { ApprovalRecord, OrderSnapshot, PlanRecord } from './ports.ts'

export type AddressBook = Readonly<Record<string, string>>

export function planRecordOf(
  snapshot: OrderSnapshot,
  variant: PlanVariant,
): PlanRecord | undefined {
  return snapshot.plans.find((plan) => plan.variant === variant)
}

// An approval counts only for the exact body it signed, never for a rebuilt plan or the other one.
export function approvalsOf(snapshot: OrderSnapshot, plan: PlanRecord): readonly ApprovalRecord[] {
  return snapshot.approvals.filter(
    (approval) => approval.variant === plan.variant && approval.bodyHash === plan.bodyHash,
  )
}

export function addressBook(snapshot: OrderSnapshot): AddressBook {
  const addresses: Record<string, string> = {}
  for (const participant of snapshot.participants) {
    if (participant.address) addresses[participant.participantId] = participant.address
  }
  return addresses
}
