import type { OrderView } from '../../contracts/view.ts'
import type { Language, Phrases } from '../copy.ts'
import { formatAmount, shortAddress, unitOf } from '../format.ts'
import { StatusBadge } from './Status.tsx'

export function Totals({
  order,
  phrases,
  language,
}: {
  order: OrderView
  phrases: Phrases
  language: Language
}) {
  const unit = unitOf(order.targetAssetLabel)
  return (
    <div className="totals">
      <p className="note">{phrases.groupTotal}</p>
      <p className="money">{`${formatAmount(order.targetTotalAmount, language)} ${unit}`}</p>
      <p className="note">{phrases.collected}</p>
      <p className="money">{`${formatAmount(order.settledAmount, language)} ${unit}`}</p>
    </div>
  )
}

export function Roster({ order, phrases }: { order: OrderView; phrases: Phrases }) {
  return (
    <section className="card" aria-labelledby="roster-title">
      <h2 id="roster-title">{phrases.participants}</h2>
      <ul className="roster">
        {order.participants.map((participant) => {
          const plans = order.plans.filter((plan) => plan.signedBy.includes(participant.id))
          const signed = plans.length > 0
          const names = plans.map((plan) => plan.variant).join(', ')
          return (
            <li key={participant.id}>
              <span>{participant.displayName}</span>
              <span className="address">
                {participant.address ? shortAddress(participant.address) : '-'}
              </span>
              <StatusBadge
                kind={signed ? 'signed' : 'waiting'}
                label={signed ? `${phrases.signed}: ${names}` : phrases.waiting}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
