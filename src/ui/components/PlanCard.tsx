import type { LegView, OrderView, PlanView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'
import { trimAmount } from '../format.ts'
import { SigningFacts } from './Facts.tsx'

export type PlanCardProps = {
  order: OrderView
  plan: PlanView
  phrases: Phrases
  language: string
  viewerId: string | undefined
  busy: boolean
  onSign: (variant: 'A' | 'B') => void
}

const unitOf = (label: string) => label.split(':')[0] ?? label

function ShareAmount({ leg, order }: { leg: LegView; order: OrderView }) {
  return (
    <p className="money total">
      {trimAmount(leg.targetAmount)} {unitOf(order.targetAssetLabel)}
    </p>
  )
}

function SourceNote({ leg, phrases }: { leg: LegView; phrases: Phrases }) {
  if (!leg.converts) return null
  return (
    <p className="note">
      {phrases.converts} · {phrases.sourceCap} {trimAmount(leg.sourceMaxAmount ?? '0')}{' '}
      {unitOf(leg.sourceLabel)}
    </p>
  )
}

function signLabel(phrases: Phrases, signed: boolean, primary: boolean): string {
  if (signed) return phrases.signed
  return primary ? phrases.signPrimary : phrases.signBackup
}

export function PlanCard({
  order,
  plan,
  phrases,
  language,
  viewerId,
  busy,
  onSign,
}: PlanCardProps) {
  const myLeg = plan.legs.find((entry) => entry.payerId === viewerId)
  const alreadySigned = viewerId !== undefined && plan.signedBy.includes(viewerId)
  const primary = plan.variant === 'A'
  return (
    <section className="card plan" aria-labelledby={`plan-${plan.variant}`}>
      <h2 id={`plan-${plan.variant}`}>{primary ? 'Plan A' : 'Plan B'}</h2>
      <p className="note">
        {plan.signedBy.length} / {plan.requiredPayers.length} {phrases.signatures}
      </p>
      {myLeg ? (
        <ShareAmount leg={myLeg} order={order} />
      ) : (
        <p className="note">{phrases.stayOnPrimary}</p>
      )}
      {myLeg ? <SourceNote leg={myLeg} phrases={phrases} /> : null}
      {primary ? null : <p className="note">{phrases.backupExplained}</p>}
      <SigningFacts order={order} plan={plan} phrases={phrases} language={language} />
      {myLeg ? (
        <button
          type="button"
          className="primary"
          disabled={busy || alreadySigned || !plan.open}
          onClick={() => onSign(plan.variant)}
        >
          {signLabel(phrases, alreadySigned, primary)}
        </button>
      ) : null}
    </section>
  )
}
