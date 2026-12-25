import { attemptHoldsChannel } from '../domain/lifecycle.ts'
import { type OrderTerms, planPayers } from '../domain/terms.ts'
import { buildWindows, windowsDisjoint } from '../domain/windows.ts'
import type { AttemptRecord, OrderSnapshot, PlanRecord, Services } from './ports.ts'
import { readPlanQuote } from './quotes.ts'
import { fail, type Outcome, succeed } from './result.ts'
import { type AddressBook, addressBook } from './snapshot.ts'

export type OpenAttemptCommand = Readonly<{
  orderId: string
  merchantId: string
  isolatedChannel?: boolean
}>
export type OpenedAttempt = Readonly<{ attemptId: string; revision: number; sequence: string }>

function payerWithoutAddress(terms: OrderTerms, addresses: AddressBook): string | undefined {
  return terms.plans.flatMap(planPayers).find((payerId) => !Object.hasOwn(addresses, payerId))
}

type QuoteBook = Readonly<Record<string, PlanRecord['references']>>
type QuoteOutcome =
  Readonly<{ ok: true; references: QuoteBook }> | Readonly<{ ok: false; detail: string }>

// A conversion cap that no live route supports must not reach a payer's wallet at all.
async function readQuotes(
  services: Services,
  snapshot: OrderSnapshot,
  addresses: AddressBook,
): Promise<QuoteOutcome> {
  const references: Record<string, PlanRecord['references']> = {}
  for (const plan of snapshot.order.terms.plans) {
    const reading = await readPlanQuote(services, snapshot.order.terms, plan, addresses)
    if (!reading.ok) return { ok: false, detail: `plan ${plan.variant} quote ${reading.detail}` }
    references[plan.variant] = Object.fromEntries(
      reading.legs.flatMap((leg) =>
        leg.referenceAmount === undefined ? [] : [[leg.payerId, leg.referenceAmount]],
      ),
    )
  }
  return { ok: true, references }
}

type Reservation = Readonly<{ channel: string; sequence: string; ledgerTimeSeconds: number }>

async function reserveChannel(
  services: Services,
  snapshot: OrderSnapshot,
  isolated: boolean,
): Promise<Outcome<Reservation>> {
  const { ledger, store } = services
  const channel = isolated ? ledger.orderChannel(snapshot.order.id) : ledger.channelAddress
  const { channelSequence, ledgerFresh, ledgerTimeSeconds } = await ledger.status(channel)
  if (!ledgerFresh) return fail('ledger_unavailable', 'no recently closed ledger')
  if (channelSequence === undefined) return fail('not_ready', 'fee channel is not funded yet')
  await store.expireLapsedAttempts(channel, ledgerTimeSeconds)
  const current = await store.readSnapshot(snapshot.order.id)
  if (current?.attempt && attemptHoldsChannel(current.attempt.stage)) {
    return fail('conflict', 'an attempt already holds the channel')
  }
  const sequence = (BigInt(channelSequence) + 1n).toString()
  return succeed({ channel, sequence, ledgerTimeSeconds })
}

export async function openAttempt(
  services: Services,
  command: OpenAttemptCommand,
): Promise<Outcome<OpenedAttempt>> {
  const snapshot = await services.store.readSnapshot(command.orderId)
  if (!snapshot) return fail('not_found', 'order does not exist')
  if (snapshot.order.merchantId !== command.merchantId) return fail('forbidden', 'not the merchant')
  if (snapshot.order.status !== 'OPEN') return fail('invalid_state', 'order is closed')
  const addresses = addressBook(snapshot)
  const absentee = payerWithoutAddress(snapshot.order.terms, addresses)
  if (absentee) return fail('not_ready', `participant ${absentee} has no address`)

  const reserved = await reserveChannel(services, snapshot, command.isolatedChannel === true)
  if (!reserved.ok) return reserved
  const { channel, sequence } = reserved.value
  const windows = buildWindows(
    reserved.value.ledgerTimeSeconds,
    snapshot.order.primaryHoldSeconds,
    snapshot.order.backupHoldSeconds,
  )
  if (!windowsDisjoint(windows)) return fail('invalid_terms', 'plan windows overlap')
  const quoted = await readQuotes(services, snapshot, addresses)
  if (!quoted.ok) return fail('invalid_terms', quoted.detail)
  const revision = (snapshot.attempt?.revision ?? 0) + 1
  const built = await services.ledger.buildPlans({
    terms: snapshot.order.terms,
    addresses,
    channel,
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
    channel,
    sequence,
    windows,
    stage: 'COLLECTING',
    expectedHash: undefined,
  }
  const plans: PlanRecord[] = built.map((plan) => ({
    attemptId,
    ...plan,
    references: quoted.references[plan.variant] ?? {},
  }))
  const stored = await services.store.openAttempt(attempt, plans, snapshot.order.version)
  if (stored === 'stale') return fail('conflict', 'the order changed while plans were built')
  if (stored === 'conflict') return fail('conflict', 'another attempt already holds the channel')
  services.notifier.publish(snapshot.order.id, snapshot.order.version)
  return succeed({ attemptId, revision, sequence })
}
