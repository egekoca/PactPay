import { type ReactNode, useState } from 'react'
import type { DrawQr } from '../contracts/qr.ts'
import type { FundTestAccount, OpenTestMerchant } from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import type { BookingKind } from './bookingKind.ts'
import { BookingTitle } from './components/Booking.tsx'
import { Countdown } from './components/Countdown.tsx'
import { Failure } from './components/Failure.tsx'
import { InviteList } from './components/InviteList.tsx'
import { OrderForm } from './components/OrderForm.tsx'
import { OrderPreview } from './components/OrderPreview.tsx'
import { ReceiptCard } from './components/Receipt.tsx'
import { RefundPanel } from './components/Refund.tsx'
import { Roster } from './components/Roster.tsx'
import { StatusLine, stageLabel } from './components/Status.tsx'
import { Money } from './components/Token.tsx'
import type { Language, Phrases } from './copy.ts'
import { windowLabel } from './format.ts'
import { defaultDraft } from './orderDraft.ts'
import {
  type MerchantAction,
  type MerchantOrder,
  merchantApi,
  useMerchantOrder,
} from './useMerchantOrder.ts'
import { useOrderStream } from './useOrderStream.ts'
import { useTestMerchant } from './useTestMerchant.ts'

export type MerchantConsoleProps = {
  phrases: Phrases
  language: Language
  fundTestAccount: FundTestAccount
  openTestMerchant: OpenTestMerchant
  onTrial: () => void
  wallet: WalletSigner
  drawQr: DrawQr
  initialKind: BookingKind
}

function PlanRows({
  order,
  phrases,
  language,
}: {
  order: OrderView
  phrases: Phrases
  language: Language
}) {
  return (
    <ul className="roster">
      {order.plans.map((plan) => (
        <li key={plan.variant}>
          <span>{`Plan ${plan.variant}`}</span>
          <span>{`${plan.signedBy.length} / ${plan.requiredPayers.length} ${phrases.signatures}`}</span>
          <span className="note">{windowLabel(plan.startSeconds, plan.endSeconds, language)}</span>
          <Countdown plan={plan} phrases={phrases} />
        </li>
      ))}
    </ul>
  )
}

function Actions({
  order,
  phrases,
  busy,
  onAction,
}: {
  order: OrderView
  busy: boolean
  phrases: Phrases
  onAction: (action: MerchantAction) => void
}) {
  const [confirmation, setConfirmation] = useState('')
  if (order.status !== 'OPEN') return null
  if (order.stage === 'UNKNOWN' || order.stage === 'SUBMITTED' || order.stage === 'SIGNING') {
    return (
      <button type="button" disabled={busy} onClick={() => onAction('reconcile')}>
        {phrases.reconcile}
      </button>
    )
  }
  const lastSecond = Math.max(...order.plans.map((plan) => plan.endSeconds))
  if (order.stage !== 'COLLECTING' || lastSecond * 1000 < Date.now()) {
    return (
      <button type="button" disabled={busy} onClick={() => onAction('attempt')}>
        {phrases.openAttempt}
      </button>
    )
  }
  const backup = order.plans.find((plan) => plan.variant === 'B' && plan.open)?.bodyHash
  return (
    <div className="actions">
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => onAction('releaseA')}
      >{`${phrases.release} A`}</button>
      {backup ? (
        <>
          <label className="confirmation">
            <input
              type="checkbox"
              checked={confirmation === backup}
              onChange={(event) => setConfirmation(event.target.checked ? backup : '')}
            />
            {phrases.confirmAvailability}
          </label>
          <button
            type="button"
            disabled={busy || confirmation !== backup}
            onClick={() => {
              setConfirmation('')
              onAction({ inventoryConfirmedFor: backup })
            }}
          >{`${phrases.release} B`}</button>
        </>
      ) : null}
    </div>
  )
}

function OrderPanel({
  order,
  phrases,
  language,
  busy,
  onAction,
}: {
  order: OrderView
  busy: boolean
  phrases: Phrases
  language: Language
  onAction: (action: MerchantAction) => void
}) {
  const stage = stageLabel(phrases, order)
  return (
    <section className="card">
      <BookingTitle bookingRef={order.bookingRef} phrases={phrases} level="h2" />
      <StatusLine stage={stage} />
      <Money
        amount={order.settledAmount}
        of={order.targetTotalAmount}
        asset={order.targetAssetLabel}
        network={order.network}
        language={language}
        size="large"
      />
      <PlanRows order={order} phrases={phrases} language={language} />
      <Actions order={order} phrases={phrases} busy={busy} onAction={onAction} />
    </section>
  )
}

function TestAccount({
  phrases,
  state,
  onStart,
}: {
  phrases: Phrases
  state: 'idle' | 'opening' | 'failed'
  onStart: () => void
}) {
  return (
    <div className="testAccount">
      <button type="button" disabled={state === 'opening'} onClick={onStart}>
        {phrases.openTestAccount}
      </button>
      <p className="note" role="status">
        {state === 'idle' ? phrases.testAccountNote : null}
        {state === 'opening' ? phrases.openingAccount : null}
        {state === 'failed' ? phrases.networkBusy : null}
      </p>
    </div>
  )
}

function OpenOrder({
  order,
  phrases,
  language,
  merchant,
  wallet,
}: {
  order: OrderView
  phrases: Phrases
  language: Language
  merchant: MerchantOrder
  wallet: WalletSigner
}) {
  return (
    <div>
      <OrderPanel
        order={order}
        phrases={phrases}
        language={language}
        busy={merchant.busy}
        onAction={merchant.act}
      />
      <Failure message={merchant.message} />
      <Roster order={order} phrases={phrases} language={language} />
      <ReceiptCard order={order} phrases={phrases} language={language} />
      <RefundPanel
        order={order}
        phrases={phrases}
        busy={merchant.busy}
        onRefund={() => merchant.refund(order, wallet)}
        onRecheck={() => merchant.act('reconcile')}
      />
    </div>
  )
}

function OrderSide({
  order,
  phrases,
  merchant,
  drawQr,
  children,
}: {
  order: OrderView
  phrases: Phrases
  merchant: MerchantOrder
  drawQr: DrawQr
  children: ReactNode
}) {
  return (
    <div>
      <InviteList
        invites={merchant.invites}
        order={order}
        phrases={phrases}
        origin={window.location.origin}
        drawQr={drawQr}
      />
      <details className="another">
        <summary>{phrases.newOrder}</summary>
        {children}
      </details>
    </div>
  )
}

export function MerchantConsole({
  phrases,
  language,
  fundTestAccount,
  openTestMerchant,
  onTrial,
  wallet,
  drawQr,
  initialKind,
}: MerchantConsoleProps) {
  const [draft, setDraft] = useState({ ...defaultDraft, kind: initialKind })
  const [key, setKey] = useState('')
  const merchant = useMerchantOrder(fundTestAccount, phrases)
  const test = useTestMerchant(openTestMerchant, (destination) =>
    setDraft((current) => ({ ...current, destination })),
  )
  const order = useOrderStream(merchantApi, merchant.orderId)
  const form = (
    <OrderForm
      onTrial={onTrial}
      testAccount={<TestAccount phrases={phrases} state={test.state} onStart={test.start} />}
      draft={draft}
      phrases={phrases}
      message={order ? '' : merchant.message}
      busy={merchant.busy}
      onChange={setDraft}
      merchantKey={key}
      onKey={setKey}
      onSubmit={() => merchant.create(key, draft)}
    />
  )
  if (!order)
    return (
      <div className="sheet">
        {form}
        <OrderPreview draft={draft} phrases={phrases} language={language} />
      </div>
    )
  const signer = test.walletFor(order.destination) ?? wallet
  const shared = { order, phrases, merchant }
  return (
    <div className="sheet">
      <OpenOrder {...shared} language={language} wallet={signer} />
      <OrderSide {...shared} drawQr={drawQr}>
        {form}
      </OrderSide>
    </div>
  )
}
