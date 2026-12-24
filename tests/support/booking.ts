import { submitApproval } from '../../src/application/approvals.ts'
import { createOrder } from '../../src/application/createOrder.ts'
import { bindAddress, redeemInvite } from '../../src/application/membership.ts'
import type { OrderTerms, PlanVariant } from '../../src/domain/terms.ts'
import type { Harness } from './harness.ts'

const guests = [
  { id: 'ege', displayName: 'Ege' },
  { id: 'emir', displayName: 'Emir' },
  { id: 'deniz', displayName: 'Deniz' },
]

type BookingChange = Readonly<{ terms?: OrderTerms; participants?: typeof guests }>

export async function createBooking(
  harness: Harness,
  bookingRef: string,
  { terms = harness.terms, participants = guests }: BookingChange = {},
) {
  const created = await createOrder(harness.services, {
    merchantId: harness.merchantId,
    bookingRef,
    terms,
    participants,
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  })
  if (!created.ok) throw new Error(`order refused: ${created.detail}`)
  return created.value
}

export async function joinBooking(harness: Harness, bookingRef: string, change?: BookingChange) {
  const { orderId, invites } = await createBooking(harness, bookingRef, change)
  for (const invite of invites) {
    const member = await redeemInvite(harness.services, invite.code)
    if (!member.ok) throw new Error(`invite refused: ${member.detail}`)
    const wallet = harness.wallets[invite.participantId]
    if (!wallet) throw new Error(`no wallet for ${invite.participantId}`)
    const bound = await bindAddress(harness.services, member.value, wallet.publicKey())
    if (!bound.ok) throw new Error(`address refused: ${bound.detail}`)
  }
  return orderId
}

export async function signPlan(
  harness: Harness,
  orderId: string,
  variant: PlanVariant,
  payerIds: readonly string[],
) {
  const snapshot = await harness.services.store.readSnapshot(orderId)
  const plan = snapshot?.plans.find((entry) => entry.variant === variant)
  if (!plan) throw new Error(`plan ${variant} is missing`)
  for (const participantId of payerIds) {
    const approval = await submitApproval(harness.services, {
      orderId,
      participantId,
      variant,
      signedXdr: harness.signAs(participantId, plan.unsignedXdr),
    })
    if (!approval.ok) throw new Error(`signature refused: ${approval.detail}`)
  }
  return plan
}
