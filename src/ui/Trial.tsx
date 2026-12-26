import { useState } from 'react'
import { type OpenTrialWallets, trialGuests } from '../contracts/trial.ts'
import type { OrderView, PlanView } from '../contracts/view.ts'
import { Avatar } from './components/Avatar.tsx'
import { BookingTitle } from './components/Booking.tsx'
import { Countdown } from './components/Countdown.tsx'
import { SigningFacts } from './components/Facts.tsx'
import { Failure } from './components/Failure.tsx'
import { ReceiptCard } from './components/Receipt.tsx'
import { RefundPanel } from './components/Refund.tsx'
import { StatusLine, stageLabel } from './components/Status.tsx'
import { Money } from './components/Token.tsx'
import type { Language, Phrases } from './copy.ts'
import { formatAmount } from './format.ts'
import { type TrialPhrases, trialCopy } from './trialCopy.ts'
import { useNowSeconds } from './useNowSeconds.ts'
import { type TrialState, useTrial } from './useTrial.ts'

type View = Readonly<{
  trial: TrialState
  text: TrialPhrases
  phrases: Phrases
  language: Language
}>
type OrderScope = View & Readonly<{ order: OrderView; plan: PlanView }>

// Ledger close times trail the wall clock by a few seconds.
const ledgerLagSeconds = 7

function Fault({ trial, text }: Pick<View, 'trial' | 'text'>) {
  if (!trial.fault) return null
  return <Failure message={`${text[trial.fault.kind]} ${trial.fault.detail}`.trim()} />
}

function Intro({ trial, text }: Pick<View, 'trial' | 'text'>) {
  const { step } = trial
  return (
    <section className="card trialIntro">
      <h1>{text.title}</h1>
      <p>{text.lead}</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={trial.busy}
          onClick={() => trial.start('A')}
        >
          {text.startA}
        </button>
        <button type="button" disabled={trial.busy} onClick={() => trial.start('B')}>
          {text.startB}
        </button>
      </div>
      <p className="note" role="status">
        {step === 'idle' || step === 'ready' ? text.timing : text[step]}
      </p>
      <p className="note">{text.keepTab}</p>
      <Fault trial={trial} text={text} />
    </section>
  )
}

function Guests({ trial, text, phrases, language, order, plan }: OrderScope) {
  return (
    <section className="card">
      <h2>{text.guestsTitle}</h2>
      <p className="note">{text.signOnly}</p>
      <ul className="roster">
        {trialGuests.map((guest) => {
          const leg = plan.legs.find((entry) => entry.payerId === guest)
          const signed = plan.signedBy.includes(guest)
          const seat = order.participants.findIndex((entry) => entry.id === guest)
          const name = order.participants[seat]?.displayName ?? guest
          const amount = formatAmount(leg?.targetAmount ?? '0', language)
          return (
            <li key={guest}>
              <span className="person">
                <Avatar seat={seat} />
                <span>
                  <strong>{name}</strong>
                  <span className="note trialBalance">
                    {trial.balances
                      ? `${formatAmount(trial.balances[guest], language)} PPUSD`
                      : '-'}
                  </span>
                </span>
              </span>
              {leg ? (
                <button
                  type="button"
                  disabled={trial.busy || signed || !plan.open}
                  onClick={() => trial.sign(guest)}
                >
                  {signed ? phrases.signed : `${name}: ${text.sign} ${amount} PPUSD`}
                </button>
              ) : (
                <span className="note">{text.left}</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function collectBlocker({ trial, text, plan, order }: OrderScope, now: number): string | undefined {
  if (order.stage === 'FAILED') return text.failed
  if (now > plan.endSeconds) return text.lapsed
  if (plan.signedBy.length < plan.requiredPayers.length) return text.waitSignatures
  const wait = plan.startSeconds + ledgerLagSeconds - now
  if (trial.scenario === 'B' && wait > 0) return `${text.waitWindow} ${wait}`
  return undefined
}

function Collect(scope: OrderScope) {
  const { trial, text, phrases, order } = scope
  const now = useNowSeconds()
  const [confirmed, setConfirmed] = useState(false)
  if (order.stage === 'UNKNOWN' || order.stage === 'SUBMITTED') {
    return (
      <button type="button" disabled={trial.busy} onClick={trial.reconcile}>
        {phrases.reconcile}
      </button>
    )
  }
  const blocker = collectBlocker(scope, now)
  const needsConfirmation = trial.scenario === 'B'
  return (
    <>
      {needsConfirmation ? (
        <label className="confirmation">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {text.confirm}
        </label>
      ) : null}
      <button
        type="button"
        className="primary"
        disabled={trial.busy || blocker !== undefined || (needsConfirmation && !confirmed)}
        onClick={trial.release}
      >
        {text.collect}
      </button>
      {blocker ? <p className="note">{blocker}</p> : null}
    </>
  )
}

function SecondCollection({ trial, text }: Pick<View, 'trial' | 'text'>) {
  return (
    <section className="card">
      <h2>{text.proofTitle}</h2>
      <p>{text.proof}</p>
      <button type="button" disabled={trial.busy} onClick={trial.collectAgain}>
        {text.again}
      </button>
      <p role="status">{trial.refusal ? `${text.refused} ${trial.refusal}` : null}</p>
    </section>
  )
}

function Merchant(scope: OrderScope) {
  const { trial, text, phrases, language, order } = scope
  const paid = order.status === 'PAID'
  return (
    <section className="card">
      <BookingTitle bookingRef={order.bookingRef} phrases={phrases} level="h2" />
      <h2>{text.merchantTitle}</h2>
      <StatusLine stage={stageLabel(phrases, order)} />
      <Money
        amount={order.settledAmount}
        of={order.targetTotalAmount}
        asset={order.targetAssetLabel}
        network={order.network}
        language={language}
        size="large"
      />
      {trial.balances ? (
        <p className="note">
          {`${text.merchantBalance}: ${formatAmount(trial.balances.merchant, language)} PPUSD`}
        </p>
      ) : null}
      {paid ? null : <Collect {...scope} />}
      <Fault trial={trial} text={text} />
    </section>
  )
}

function Room(props: View) {
  const { trial, text, phrases, language } = props
  const { order } = trial
  const plan = order?.plans.find((entry) => entry.variant === trial.scenario)
  if (!order || !plan) return <p className="note">{phrases.loading}</p>
  const scope = { ...props, order, plan }
  return (
    <div className="sheet">
      <div>
        <Guests {...scope} />
        <section className="card">
          <h2>{`Plan ${plan.variant}`}</h2>
          <Countdown plan={plan} phrases={phrases} />
          <SigningFacts order={order} plan={plan} phrases={phrases} language={language} />
        </section>
      </div>
      <div>
        <Merchant {...scope} />
        {order.receipt ? (
          <>
            <ReceiptCard order={order} phrases={phrases} language={language} />
            <SecondCollection trial={trial} text={text} />
            <RefundPanel
              order={order}
              phrases={phrases}
              busy={trial.busy}
              onRefund={trial.refund}
              onRecheck={trial.reconcile}
            />
          </>
        ) : null}
        <button type="button" className="trialRestart" onClick={trial.reset} disabled={trial.busy}>
          {text.restart}
        </button>
      </div>
    </div>
  )
}

export function Trial({
  language,
  phrases,
  openWallets,
}: Readonly<{ language: Language; phrases: Phrases; openWallets: OpenTrialWallets }>) {
  const trial = useTrial(openWallets, phrases)
  const text = trialCopy[language]
  return trial.step === 'ready' ? (
    <Room trial={trial} text={text} phrases={phrases} language={language} />
  ) : (
    <div className="trialStart">
      <Intro trial={trial} text={text} />
    </div>
  )
}
