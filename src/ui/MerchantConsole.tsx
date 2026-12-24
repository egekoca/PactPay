import { useState } from 'react'
import type { DrawQr } from '../contracts/qr.ts'
import type { FundTestAccount, OpenTestMerchant } from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import { Countdown } from './components/Countdown.tsx'
import { Failure } from './components/Failure.tsx'
import { InviteList } from './components/InviteList.tsx'
import { OrderForm } from './components/OrderForm.tsx'
import { ReceiptCard } from './components/Receipt.tsx'
import { RefundPanel } from './components/Refund.tsx'
import { StatusLine, stageLabel } from './components/Status.tsx'
import type { Language, Phrases } from './copy.ts'
import { formatAmount, unitOf, windowLabel } from './format.ts'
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
  const stage = stageLabel(phrases, order.stage, order.status === 'PAID')
  const unit = unitOf(order.targetAssetLabel)
  return (
    <section className="card" aria-labelledby="order-title">
      <h2 id="order-title">{order.bookingRef}</h2>
      <StatusLine stage={stage} />
      <p className="money total">
        {`${formatAmount(order.settledAmount, language)} / ${formatAmount(order.targetTotalAmount, language)} ${unit}`}
      </p>
      <PlanRows order={order} phrases={phrases} language={language} />
      <Actions order={order} phrases={phrases} busy={busy} onAction={onAction} />
      {order.receipt ? (
        <ReceiptCard receipt={order.receipt} phrases={phrases} language={language} />
      ) : null}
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
    <>
      <OrderPanel
        order={order}
        phrases={phrases}
        language={language}
        busy={merchant.busy}
        onAction={merchant.act}
      />
      <RefundPanel
        order={order}
        phrases={phrases}
        busy={merchant.busy}
        onRefund={() => merchant.refund(order, wallet)}
        onRecheck={() => merchant.act('reconcile')}
      />
      <Failure message={merchant.message} />
    </>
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
}: MerchantConsoleProps) {
  const [draft, setDraft] = useState(defaultDraft)
  const [key, setKey] = useState('')
  const merchant = useMerchantOrder(fundTestAccount, phrases)
  const test = useTestMerchant(openTestMerchant, (destination) =>
    setDraft((current) => ({ ...current, destination })),
  )
  const order = useOrderStream(merchantApi, merchant.orderId)
  const signer = test.merchant?.address === order?.destination ? test.merchant?.wallet : wallet
  return (
    <div className="sheet">
      <div>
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
        <InviteList
          invites={merchant.invites}
          order={order}
          phrases={phrases}
          origin={window.location.origin}
          drawQr={drawQr}
        />
      </div>
      <div>
        {order ? (
          <OpenOrder
            order={order}
            phrases={phrases}
            language={language}
            merchant={merchant}
            wallet={signer ?? wallet}
          />
        ) : null}
      </div>
    </div>
  )
}
