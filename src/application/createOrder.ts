import { checkTerms, type OrderTerms, planPayers } from '../domain/terms.ts'
import type { InviteRecord, OrderRecord, ParticipantRecord, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type CreateOrderCommand = Readonly<{
  merchantId: string
  bookingRef: string
  terms: OrderTerms
  participants: readonly Readonly<{ id: string; displayName: string }>[]
  primaryHoldSeconds: number
  backupHoldSeconds: number
}>
export type CreatedOrder = Readonly<{
  orderId: string
  invites: readonly Readonly<{ participantId: string; code: string }>[]
}>

function unknownPayer(command: CreateOrderCommand): string | undefined {
  const known = new Set(command.participants.map((participant) => participant.id))
  for (const plan of command.terms.plans) {
    for (const payerId of planPayers(plan)) {
      if (!known.has(payerId)) return payerId
    }
  }
  return undefined
}

export async function createOrder(
  services: Services,
  command: CreateOrderCommand,
): Promise<Outcome<CreatedOrder>> {
  const terms = checkTerms(command.terms)
  if (!terms.ok) return fail('invalid_terms', terms.reason)
  const stranger = unknownPayer(command)
  if (stranger) return fail('invalid_terms', `unknown payer ${stranger}`)
  const existing = await services.store.findOrderByBooking(command.merchantId, command.bookingRef)
  if (existing) return fail('conflict', 'booking reference already open')

  const orderId = services.ids.newId()
  const order: OrderRecord = {
    id: orderId,
    merchantId: command.merchantId,
    bookingRef: command.bookingRef,
    terms: command.terms,
    status: 'OPEN',
    version: 1,
    primaryHoldSeconds: command.primaryHoldSeconds,
    backupHoldSeconds: command.backupHoldSeconds,
    releasedVariant: undefined,
    inventoryHeld: true,
  }
  const participants: ParticipantRecord[] = []
  const invites: InviteRecord[] = []
  const codes: { participantId: string; code: string }[] = []
  for (const entry of command.participants) {
    participants.push({
      orderId,
      participantId: entry.id,
      displayName: entry.displayName,
      address: undefined,
    })
    const code = services.ids.newInviteCode()
    codes.push({ participantId: entry.id, code })
    invites.push({
      orderId,
      participantId: entry.id,
      codeDigest: services.ids.digest(code),
      redeemedAtSeconds: undefined,
    })
  }
  await services.store.createOrder(order, participants, invites)
  services.notifier.publish(orderId, order.version)
  return succeed({ orderId, invites: codes })
}
