import { type PlanVariant, planOf } from '../domain/terms.ts'
import type { Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type ApproveCommand = Readonly<{
  orderId: string
  participantId: string
  variant: PlanVariant
  signedXdr: string
}>
export type ApprovalResult = Readonly<{ stored: boolean; signedCount: number; required: number }>

export async function submitApproval(
  services: Services,
  command: ApproveCommand,
): Promise<Outcome<ApprovalResult>> {
  const snapshot = await services.store.readSnapshot(command.orderId)
  if (!snapshot?.attempt) return fail('not_found', 'no open attempt for this order')
  const { attempt, order } = snapshot
  if (attempt.stage !== 'COLLECTING') return fail('invalid_state', 'attempt is not collecting')
  const plan = planOf(order.terms, command.variant)
  if (!plan) return fail('not_found', `plan ${command.variant} is not offered`)
  const leg = plan.legs.find((entry) => entry.payerId === command.participantId)
  if (!leg) return fail('forbidden', `plan ${command.variant} has no share for this participant`)
  const participant = snapshot.participants.find(
    (entry) => entry.participantId === command.participantId,
  )
  if (!participant?.address) return fail('not_ready', 'participant has no verified address')
  const record = snapshot.plans.find((entry) => entry.variant === command.variant)
  if (!record) return fail('not_found', 'plan body is missing')

  // An approval is bound to one body hash, so a signature collected for A cannot release B.
  const verdict = await services.ledger.verifyApproval({
    unsignedXdr: record.unsignedXdr,
    signedXdr: command.signedXdr,
    expectedBodyHash: record.bodyHash,
    signerAddress: participant.address,
  })
  if (!verdict.ok) return fail('invalid_signature', verdict.reason)
  const stored = await services.store.saveApproval({
    attemptId: attempt.id,
    variant: command.variant,
    bodyHash: record.bodyHash,
    participantId: command.participantId,
    signerAddress: participant.address,
    signatureBase64: verdict.signatureBase64,
  })
  const signers = new Set(
    snapshot.approvals
      .filter((entry) => entry.variant === command.variant && entry.bodyHash === record.bodyHash)
      .map((entry) => entry.participantId),
  )
  signers.add(command.participantId)
  services.notifier.publish(order.id, order.version)
  return succeed({
    stored: stored === 'stored',
    signedCount: signers.size,
    required: plan.legs.length,
  })
}
