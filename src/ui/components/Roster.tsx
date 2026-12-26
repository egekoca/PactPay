import type { OrderView } from '../../contracts/view.ts'
import type { Language, Phrases } from '../copy.ts'
import { shortAddress } from '../format.ts'
import { type PayerState, payerState } from '../settlementLines.ts'
import { Avatar } from './Avatar.tsx'
import { StatusBadge, type StatusKind } from './Status.tsx'
import { Money } from './Token.tsx'

type RosterProps = { order: OrderView; phrases: Phrases; language: Language }

export function Totals({ order, phrases, language }: RosterProps) {
  const money = { asset: order.targetAssetLabel, network: order.network, language }
  return (
    <dl className="totals">
      <div>
        <dt className="note">{phrases.groupTotal}</dt>
        <dd>
          <Money amount={order.targetTotalAmount} {...money} />
        </dd>
      </div>
      <div>
        <dt className="note">{phrases.collected}</dt>
        <dd>
          <Money amount={order.settledAmount} {...money} />
        </dd>
      </div>
    </dl>
  )
}

const badgeKind: Readonly<Record<PayerState, StatusKind>> = {
  refunded: 'waiting',
  paid: 'paid',
  notCharged: 'waiting',
  signed: 'signed',
  waiting: 'waiting',
}

// Before a payment the row shows the main plan's share, afterwards what was really paid.
function shareOf(order: OrderView, participantId: string): string | undefined {
  const variant = order.receipt?.variant ?? 'A'
  const plan = order.plans.find((entry) => entry.variant === variant)
  return plan?.legs.find((leg) => leg.payerId === participantId)?.targetAmount
}

function stateLabel(order: OrderView, participantId: string, phrases: Phrases): string {
  const state = payerState(order, participantId)
  if (state !== 'signed') return phrases[state]
  const signed = order.plans.filter((plan) => plan.signedBy.includes(participantId))
  return `${phrases.signed}: ${signed.map((plan) => plan.variant).join(', ')}`
}

export function Roster({ order, phrases, language }: RosterProps) {
  return (
    <section className="card" aria-labelledby="roster-title">
      <h2 id="roster-title">{phrases.participants}</h2>
      <ul className="roster">
        {order.participants.map((participant, seat) => {
          const share = shareOf(order, participant.id)
          return (
            <li key={participant.id}>
              <span className="person">
                <Avatar seat={seat} />
                <span>
                  <strong>{participant.displayName}</strong>
                  <span className="address">
                    {participant.address ? shortAddress(participant.address) : '-'}
                  </span>
                </span>
              </span>
              <span className="paidShare">
                {share ? (
                  <Money
                    amount={share}
                    asset={order.targetAssetLabel}
                    network={order.network}
                    language={language}
                  />
                ) : null}
                <StatusBadge
                  kind={badgeKind[payerState(order, participant.id)]}
                  label={stateLabel(order, participant.id, phrases)}
                />
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
