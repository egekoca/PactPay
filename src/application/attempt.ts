import { attemptHoldsChannel } from '../domain/lifecycle.ts'
import { planPayers } from '../domain/terms.ts'
import { buildWindows, windowsDisjoint } from '../domain/windows.ts'
import type { AttemptRecord, OrderSnapshot, PlanRecord, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type OpenAttemptCommand = Readonly<{ orderId: string; merchantId: string }>
export type OpenedAttempt = Readonly<{ attemptId: string; revision: number; sequence: string }>

function addressBook(
  snapshot: OrderSnapshot,
): Readonly<Record<string, string>> | Readonly<{ missing: string }> {
  const required = new Set(snapshot.order.terms.plans.flatMap((plan) => [...planPayers(plan)]))
  const book: Record<string, string> = {}
  for (const participantId of required) {
    const participant = snapshot.participants.find((entry) => entry.participantId === participantId)
    if (!participant?.address) return { missing: participantId }
    book[participantId] = participant.address
  }
  return book
}

export async function openAttempt(
  services: Services,
  command: OpenAttemptCommand,
): Promise<Outcome<OpenedAttempt>> {
  const snapshot = await services.store.readSnapshot(command.orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  if (snapshot.order.merchantId !== command.merchantId) return fail('forbidden', 'not the merchant')
  if (snapshot.order.status !== 'OPEN') return fail('invalid_state', 'order is closed')
  if (snapshot.attempt && attemptHoldsChannel(snapshot.attempt.stage)) {
    return fail('conflict', 'an attempt already holds the channel')
  }
  const book = addressBook(snapshot)
  if ('missing' in book) return fail('not_ready', `participant ${book.missing} has no address`)

  const status = await services.ledger.status()
  if (!status.ledgerFresh) return fail('ledger_unavailable', 'no recently closed ledger')
  const windows = buildWindows(
    status.ledgerTimeSeconds,
    snapshot.order.primaryHoldSeconds,
    snapshot.order.backupHoldSeconds,
  )
  if (!windowsDisjoint(windows)) return fail('invalid_terms', 'plan windows overlap')
  const revision = (snapshot.attempt?.revision ?? 0) + 1
  const sequence = (BigInt(status.channelSequence) + 1n).toString()
  const built = await services.ledger.buildPlans({
    terms: snapshot.order.terms,
    addresses: book,
    channel: services.ledger.channelAddress,
    sequence,
    windows,
    memo: `${snapshot.order.bookingRef}/${revision}`,
  })
  const attemptId = services.ids.newId()
  const attempt: AttemptRecord = {
    id: attemptId,
    orderId: snapshot.order.id,
    revision,
    network: services.ledger.network,
    channel: services.ledger.channelAddress,
    sequence,
    windows,
    stage: 'COLLECTING',
    expectedHash: undefined,
  }
  const plans: PlanRecord[] = built.map((plan) => ({ attemptId, ...plan }))
  await services.store.openAttempt(attempt, plans)
  services.notifier.publish(snapshot.order.id, snapshot.order.version)
  return succeed({ attemptId, revision, sequence })
}
