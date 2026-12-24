import { type PlanVariant, payerShare } from '../domain/terms.ts'
import type { Membership } from './membership.ts'
import type { Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'
import { addressBook } from './snapshot.ts'

export type OwnReadiness = Readonly<{
  plans: readonly Readonly<{ variant: PlanVariant; payable: boolean }>[]
}>

// Advice for one payer before they sign. Release checks every payer again on its own.
export async function readOwnReadiness(
  services: Services,
  { orderId, participantId }: Membership,
): Promise<Outcome<OwnReadiness>> {
  const snapshot = await services.store.readSnapshot(orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  const addresses = addressBook(snapshot)
  if (!addresses[participantId]) return fail('not_ready', 'participant has no verified address')
  const { destination, targetAsset, plans } = snapshot.order.terms
  const own = plans.flatMap((plan) => {
    const leg = payerShare(plan, participantId)
    return leg ? [{ variant: plan.variant, leg }] : []
  })
  const checked = await Promise.all(
    own.map(async ({ variant, leg }) => {
      const probe = { destination, targetAsset, legs: [leg], addresses }
      return { variant, payable: (await services.ledger.readiness(probe)).spendable }
    }),
  )
  return succeed({ plans: checked })
}
