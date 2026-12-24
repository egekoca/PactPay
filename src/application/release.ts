import { decide } from '../domain/decision.ts'
import type { PlanVariant } from '../domain/terms.ts'
import { assembleContext } from './facts.ts'
import type { Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'
import { planRecordOf } from './snapshot.ts'

export type ReleaseCommand = Readonly<{
  orderId: string
  merchantId: string
  variant: PlanVariant
  inventoryConfirmedFor?: string | undefined
}>
export type ReleaseResult = Readonly<{ queued: boolean; plan: PlanVariant }>

export async function releaseOrder(
  services: Services,
  command: ReleaseCommand,
): Promise<Outcome<ReleaseResult>> {
  const snapshot = await services.store.readSnapshot(command.orderId)
  if (!snapshot?.attempt) return fail('not_found', 'no open attempt for this order')
  if (snapshot.order.merchantId !== command.merchantId) return fail('forbidden', 'not the merchant')
  const context = await assembleContext(services, snapshot)
  if (!context) return fail('invalid_state', 'attempt has no context')
  const backup = planRecordOf(snapshot, 'B')
  const confirmed =
    command.variant === 'B' &&
    backup !== undefined &&
    command.inventoryConfirmedFor === backup.bodyHash
  const decision = decide({
    ...context,
    inventoryHeld: context.inventoryHeld && (command.variant === 'A' || confirmed),
    backupReleasedByMerchant: command.variant === 'B',
  })
  if (decision.action !== 'prepare_channel_signature') {
    return fail('not_ready', `${decision.action}:${decision.reason}`)
  }
  if (decision.plan !== command.variant) {
    return fail('invalid_state', `only plan ${decision.plan} is eligible right now`)
  }
  const queued = await services.store.releaseForPublish(
    snapshot.attempt.id,
    snapshot.order.version,
    {
      attemptId: snapshot.attempt.id,
      orderId: snapshot.order.id,
      variant: decision.plan,
      dedupeKey: `publish:${snapshot.attempt.id}:${decision.plan}`,
    },
  )
  if (queued === 'conflict') return fail('conflict', 'order changed while releasing')
  services.notifier.publish(snapshot.order.id, snapshot.order.version + 1)
  return succeed({ queued: true, plan: decision.plan })
}
