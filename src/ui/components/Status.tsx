import type { OrderView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'

export type StatusKind = 'signed' | 'waiting' | 'paid' | 'failed'
export type Stage = Readonly<{ kind: StatusKind; label: string; note: string }>

export function StatusBadge({ kind, label }: { kind: StatusKind; label: string }) {
  return (
    <span className="status" data-kind={kind}>
      {label}
    </span>
  )
}

// Every state carries the sentence that tells the reader what it means for their money.
export function StatusLine({ stage }: { stage: Stage }) {
  return (
    <p className="statusLine">
      <StatusBadge kind={stage.kind} label={stage.label} />
      <span className="note">{stage.note}</span>
    </p>
  )
}

export function stageLabel(phrases: Phrases, order: OrderView): Stage {
  const { stage } = order
  if (order.refund?.state === 'CONFIRMED')
    return { kind: 'signed', label: phrases.refunded, note: phrases.refundedNote }
  if (order.status === 'PAID') return { kind: 'paid', label: phrases.paid, note: phrases.paidNote }
  if (stage === 'SUBMITTED' || stage === 'UNKNOWN') {
    return { kind: 'waiting', label: phrases.checking, note: phrases.waitingNote }
  }
  if (stage === 'FAILED' || stage === 'EXPIRED' || stage === 'VOID') {
    return { kind: 'failed', label: phrases.stopped, note: phrases.failedNote }
  }
  if (stage === 'SIGNING') {
    return { kind: 'signed', label: phrases.signed, note: phrases.signedNote }
  }
  return { kind: 'waiting', label: phrases.waiting, note: phrases.signatureNotPayment }
}
