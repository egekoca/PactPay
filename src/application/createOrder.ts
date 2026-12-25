import { checkTerms, type OrderTerms, planPayers } from '../domain/terms.ts'
import type { InviteRecord, OrderRecord, ParticipantRecord, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type CreateOrderCommand = Readonly<{
  // Chosen by the caller when a retry must find the same order again.
  orderId?: string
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

// The domain checks the shape of the terms. The network and address checksums need the ledger.
function ledgerProblem({ ledger }: Services, terms: OrderTerms): string | undefined {
  const assets = [
    terms.targetAsset,
    ...terms.plans.flatMap((plan) => plan.legs.map((leg) => leg.sourceAsset)),
  ]
  if (assets.some((asset) => asset.network !== ledger.network)) return 'network'
  if (!ledger.validAddress(terms.destination)) return 'destination'
  const issuers = assets.flatMap(({ issuer }) => (issuer === undefined ? [] : [issuer]))
  return issuers.every(ledger.validAddress) ? undefined : 'issuer'
}

function draftInvites(ids: Services['ids'], participantIds: readonly string[]) {
  return participantIds.map((participantId) => {
    const code = ids.newInviteCode()
    return { participantId, code, codeDigest: ids.digest(code) }
  })
}

// Only digests are stored, so a lost answer can be repeated with new codes but never the old ones.
export async function repeatOrder(
  services: Services,
  orderId: string,
): Promise<CreatedOrder | undefined> {
  const snapshot = await services.store.readSnapshot(orderId)
  if (!snapshot) return undefined
  const drafts = draftInvites(
    services.ids,
    snapshot.participants.map((participant) => participant.participantId),
  )
  const reissued = new Set(await services.store.reissueInvites(orderId, drafts))
  const invites = drafts
    .filter((draft) => reissued.has(draft.participantId))
    .map(({ participantId, code }) => ({ participantId, code }))
  return { orderId, invites }
}

export async function createOrder(
  services: Services,
  command: CreateOrderCommand,
): Promise<Outcome<CreatedOrder>> {
  const terms = checkTerms(command.terms)
  if (!terms.ok) return fail('invalid_terms', terms.reason)
  const stranger = unknownPayer(command)
  if (stranger) return fail('invalid_terms', `unknown payer ${stranger}`)
  const problem = ledgerProblem(services, command.terms)
  if (problem) return fail('invalid_terms', problem)
  const existing = await services.store.findOrderByBooking(command.merchantId, command.bookingRef)
  if (existing) return fail('conflict', 'booking reference already open')

  const orderId = command.orderId ?? services.ids.newId()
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
  const participants: ParticipantRecord[] = command.participants.map(({ id, displayName }) => ({
    orderId,
    participantId: id,
    displayName,
    address: undefined,
  }))
  const drafts = draftInvites(
    services.ids,
    command.participants.map(({ id }) => id),
  )
  const invites: InviteRecord[] = drafts.map(({ participantId, codeDigest }) => ({
    orderId,
    participantId,
    codeDigest,
    redeemedAtSeconds: undefined,
  }))
  if ((await services.store.createOrder(order, participants, invites)) === 'conflict')
    return fail('conflict', 'booking reference already open')
  services.notifier.publish(orderId, order.version)
  return succeed({
    orderId,
    invites: drafts.map(({ participantId, code }) => ({ participantId, code })),
  })
}
