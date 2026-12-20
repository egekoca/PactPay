import type { OrderView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'
import { shortAddress, trimAmount } from '../format.ts'
import { StatusBadge } from './Status.tsx'

const unitOf = (label: string) => label.split(':')[0] ?? label

export function Totals({ order, phrases }: { order: OrderView; phrases: Phrases }) {
  const unit = unitOf(order.targetAssetLabel)
  return (
    <div className="totals">
      <p className="note">{phrases.groupTotal}</p>
      <p className="money">
        {trimAmount(order.targetTotalAmount)} {unit}
      </p>
      <p className="note">{phrases.collected}</p>
      <p className="money">
        {trimAmount(order.settledAmount)} {unit}
      </p>
      <p className="note">{phrases.signatureNotPayment}</p>
    </div>
  )
}

export function Roster({ order, phrases }: { order: OrderView; phrases: Phrases }) {
  const main = order.plans.find((plan) => plan.variant === 'A')
  return (
    <section className="card" aria-labelledby="roster-title">
      <h2 id="roster-title">{phrases.participants}</h2>
      <ul className="roster">
        {order.participants.map((participant) => {
          const signed = main?.signedBy.includes(participant.id) ?? false
          return (
            <li key={participant.id}>
              <span>{participant.displayName}</span>
              <span className="address">
                {participant.address ? shortAddress(participant.address) : '-'}
              </span>
              <StatusBadge
                kind={signed ? 'signed' : 'waiting'}
                label={signed ? phrases.signed : phrases.waiting}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
