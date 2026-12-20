export type OrderStatus = 'OPEN' | 'PAID' | 'CANCELLED' | 'REFUNDED'
export type AttemptStage =
  'COLLECTING' | 'SIGNING' | 'SUBMITTED' | 'UNKNOWN' | 'SETTLED' | 'FAILED' | 'EXPIRED' | 'VOID'

const attemptMoves: Readonly<Record<AttemptStage, readonly AttemptStage[]>> = {
  COLLECTING: ['SIGNING', 'EXPIRED', 'VOID'],
  SIGNING: ['SUBMITTED', 'COLLECTING', 'VOID'],
  SUBMITTED: ['SETTLED', 'FAILED', 'UNKNOWN'],
  // An unresolved submission is released only by reading the ledger for the same body hash.
  UNKNOWN: ['SETTLED', 'FAILED'],
  SETTLED: [],
  FAILED: [],
  EXPIRED: [],
  VOID: [],
}
const orderMoves: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  OPEN: ['PAID', 'CANCELLED'],
  PAID: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
}

const liveStages: readonly AttemptStage[] = ['COLLECTING', 'SIGNING', 'SUBMITTED', 'UNKNOWN']

export function attemptMoveAllowed(from: AttemptStage, to: AttemptStage): boolean {
  return attemptMoves[from].includes(to)
}

export function orderMoveAllowed(from: OrderStatus, to: OrderStatus): boolean {
  return orderMoves[from].includes(to)
}

export function attemptHoldsChannel(stage: AttemptStage): boolean {
  return liveStages.includes(stage)
}

export function attemptResolved(stage: AttemptStage): boolean {
  return attemptMoves[stage].length === 0
}

export function channelReleasable(stages: readonly AttemptStage[]): boolean {
  return stages.every((stage) => !attemptHoldsChannel(stage))
}
