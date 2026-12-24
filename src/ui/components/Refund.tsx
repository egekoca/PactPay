import type { OrderView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'

export type RefundPanelProps = {
  order: OrderView
  phrases: Phrases
  busy: boolean
  onRefund: () => void
  onRecheck: () => void
}

export function RefundPanel({ order, phrases, busy, onRefund, onRecheck }: RefundPanelProps) {
  if (!order.receipt) return null
  const { refund } = order
  const pending = refund?.state === 'SUBMITTED' || refund?.state === 'UNKNOWN'
  const done = refund?.state === 'CONFIRMED'
  return (
    <section className="card" aria-labelledby="refund-title">
      <h2 id="refund-title">{phrases.refund}</h2>
      <p role="status">{done ? phrases.refundDone : null}</p>
      {done ? null : (
        <p className="note">{pending ? phrases.refundPending : phrases.refundExplained}</p>
      )}
      {done || pending ? null : (
        <button type="button" disabled={busy} onClick={onRefund}>
          {phrases.refundAction}
        </button>
      )}
      {pending ? (
        <button type="button" disabled={busy} onClick={onRecheck}>
          {phrases.reconcile}
        </button>
      ) : null}
      {refund?.explorerUrl ? (
        <a href={refund.explorerUrl} target="_blank" rel="noreferrer noopener">
          {phrases.openExplorer}
        </a>
      ) : null}
    </section>
  )
}
