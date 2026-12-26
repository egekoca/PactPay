import type { OrderView } from '../contracts/view.ts'

export type SettlementLine = Readonly<{
  id: string
  name: string
  seat: number
  address: string | undefined
  amount: string
}>
export type PayerState = 'refunded' | 'paid' | 'notCharged' | 'signed' | 'waiting'

// Only the plan that settled charged anyone, so only its shares belong on the receipt.
export function settlementLines(order: OrderView): readonly SettlementLine[] {
  const plan = order.plans.find((entry) => entry.variant === order.receipt?.variant)
  return (plan?.legs ?? []).map((leg) => {
    const seat = order.participants.findIndex((entry) => entry.id === leg.payerId)
    const payer = order.participants[seat]
    return {
      id: leg.payerId,
      name: payer?.displayName ?? leg.payerId,
      seat,
      address: payer?.address,
      amount: leg.targetAmount,
    }
  })
}

export function payerState(order: OrderView, participantId: string): PayerState {
  if (order.receipt) {
    if (!settlementLines(order).some((line) => line.id === participantId)) return 'notCharged'
    return order.refund?.state === 'CONFIRMED' ? 'refunded' : 'paid'
  }
  return order.plans.some((plan) => plan.signedBy.includes(participantId)) ? 'signed' : 'waiting'
}
