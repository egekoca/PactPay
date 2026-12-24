import type { PlanVariant } from '../../contracts/order.ts'
import type { LegView, OrderView, PlanView } from '../../contracts/view.ts'
import type { Language, Phrases } from '../copy.ts'
import { formatAmount, unitOf } from '../format.ts'
import { useCountUp } from '../useCountUp.ts'
import { useTilt } from '../useTilt.ts'
import { Countdown } from './Countdown.tsx'
import { SigningFacts } from './Facts.tsx'

export type PlanCardProps = {
  order: OrderView
  plan: PlanView
  phrases: Phrases
  language: Language
  viewerId: string | undefined
  busy: boolean
  onSign: (variant: PlanVariant, bodyHash: string) => void
}

function ShareAmount({
  leg,
  order,
  language,
}: {
  leg: LegView
  order: OrderView
  language: Language
}) {
  const counted = useCountUp(leg.targetAmount)
  return (
    <p className="money total">
      {`${formatAmount(counted, language)} ${unitOf(order.targetAssetLabel)}`}
    </p>
  )
}

function SignatureRing({ signed, required }: { signed: number; required: number }) {
  const circumference = 2 * Math.PI * 16
  const ratio = required === 0 ? 0 : signed / required
  return (
    <svg className="ring" viewBox="0 0 40 40" aria-hidden="true">
      <circle className="ringTrack" cx="20" cy="20" r="16" />
      <circle
        className="ringValue"
        cx="20"
        cy="20"
        r="16"
        style={{
          strokeDasharray: String(circumference),
          strokeDashoffset: String(circumference * (1 - ratio)),
        }}
      />
      <text className="ringText" x="20" y="24" textAnchor="middle">
        {`${signed}/${required}`}
      </text>
    </svg>
  )
}

function SourceNote({
  leg,
  plan,
  phrases,
  language,
}: {
  leg: LegView
  plan: PlanView
  phrases: Phrases
  language: Language
}) {
  if (!leg.converts) return null
  const unit = unitOf(leg.sourceLabel)
  const cap = `${phrases.sourceCap} ${formatAmount(leg.sourceMaxAmount ?? '0', language)} ${unit}`
  // The payer sees the live reference next to the cap they are about to sign.
  const reference = plan.referenceAmount
    ? `${phrases.reference} ${formatAmount(plan.referenceAmount, language)} ${unit}`
    : phrases.referenceMissing
  return (
    <>
      <p className="note">{`${phrases.converts} · ${cap}`}</p>
      <p className="address">{leg.sourceLabel}</p>
      <p className="note">{reference}</p>
      <p className="note">{phrases.refundAsset}</p>
    </>
  )
}

function signLabel(
  phrases: Phrases,
  signed: boolean,
  leg: LegView,
  order: OrderView,
  language: Language,
): string {
  if (signed) return phrases.signed
  const amount = `${formatAmount(leg.targetAmount, language)} ${unitOf(order.targetAssetLabel)}`
  return language === 'en' ? `${phrases.signFor} ${amount}` : `${amount} ${phrases.signFor}`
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
  const tilt = useTilt()
  return (
    <section
      className={primary ? 'card plan lift' : 'card plan lift muted'}
      aria-labelledby={`plan-${plan.variant}`}
      ref={tilt.ref}
      style={tilt.style}
      onPointerMove={tilt.onPointerMove}
      onPointerLeave={tilt.onPointerLeave}
    >
      <header className="planHead">
        <h2 id={`plan-${plan.variant}`}>{`Plan ${plan.variant}`}</h2>
        <SignatureRing signed={plan.signedBy.length} required={plan.requiredPayers.length} />
      </header>
      <Countdown plan={plan} phrases={phrases} />
      {myLeg ? (
        <ShareAmount leg={myLeg} order={order} language={language} />
      ) : (
        <p className="note">{phrases.stayOnPrimary}</p>
      )}
      {myLeg ? <SourceNote leg={myLeg} plan={plan} phrases={phrases} language={language} /> : null}
      {primary ? null : <p className="note">{phrases.backupExplained}</p>}
      <SigningFacts order={order} plan={plan} phrases={phrases} language={language} />
      {myLeg ? (
        <button
          type="button"
          className="primary"
          disabled={busy || alreadySigned || !plan.open || !plan.bodyHash}
          onClick={() => plan.bodyHash && onSign(plan.variant, plan.bodyHash)}
        >
          {signLabel(phrases, alreadySigned, myLeg, order, language)}
        </button>
      ) : null}
    </section>
  )
}
