import { attemptHoldsChannel } from '../domain/lifecycle.ts'
import type { Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type Membership = Readonly<{ orderId: string; participantId: string }>

export async function redeemInvite(services: Services, code: string): Promise<Outcome<Membership>> {
  const digest = services.ids.digest(code)
  const invite = await services.store.findInvite(digest)
  if (!invite) return fail('not_found', 'invite code is not valid')
  // A single-use code keeps one browser session bound to one participant role.
  const redeemed = await services.store.redeemInvite(digest, services.clock.nowSeconds())
  if (!redeemed) return fail('conflict', 'invite code was already used')
  return succeed({ orderId: redeemed.orderId, participantId: redeemed.participantId })
}

export async function bindAddress(
  services: Services,
  membership: Membership,
  address: string,
): Promise<Outcome<Membership>> {
  if (!services.ledger.validAddress(address))
    return fail('invalid_terms', 'address is not a Stellar account id')
  const snapshot = await services.store.readSnapshot(membership.orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  if (snapshot.order.status !== 'OPEN') return fail('invalid_state', 'order is closed')
  const participant = snapshot.participants.find(
    (entry) => entry.participantId === membership.participantId,
  )
  if (!participant) return fail('forbidden', 'participant is not part of this order')
  if (participant.address === address) return succeed(membership)
  if (snapshot.attempt && attemptHoldsChannel(snapshot.attempt.stage)) {
    return fail('conflict', 'an attempt is already collecting signatures')
  }
  const taken = snapshot.participants.some(
    (entry) => entry.address === address && entry.participantId !== membership.participantId,
  )
  if (taken) return fail('conflict', 'address already belongs to another participant')
  const { orderId, participantId } = membership
  if (!(await services.store.setParticipantAddress(orderId, participantId, address)))
    return fail('conflict', 'an attempt is already collecting signatures')
  services.notifier.publish(membership.orderId, snapshot.order.version)
  return succeed(membership)
}
