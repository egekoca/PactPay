import { useState } from 'react'
import type { OrderView } from '../contracts/view.ts'
import { InviteList, type OrderDraft, OrderForm } from './components/OrderForm.tsx'
import { ReceiptCard } from './components/Receipt.tsx'
import { StatusLine, stageLabel } from './components/Status.tsx'
import type { Phrases } from './copy.ts'
import { formatAmount, windowLabel } from './format.ts'
import { type MerchantAction, useMerchantOrder } from './useMerchantOrder.ts'
import { useOrderStream } from './useOrderStream.ts'

export type MerchantConsoleProps = { phrases: Phrases; language: string }

function PlanRows({
  order,
  phrases,
  language,
}: {
  order: OrderView
  phrases: Phrases
  language: string
}) {
  return (
    <ul className="roster">
      {order.plans.map((plan) => (
        <li key={plan.variant}>
          <span>{`Plan ${plan.variant}`}</span>
          <span>{`${plan.signedBy.length} / ${plan.requiredPayers.length} ${phrases.signatures}`}</span>
          <span className="note">{windowLabel(plan.startSeconds, plan.endSeconds, language)}</span>
        </li>
      ))}
    </ul>
  )
}

function Actions({
  disabled,
  phrases,
  onAction,
}: {
  disabled: boolean
  phrases: Phrases
  onAction: (action: MerchantAction) => void
}) {
  return (
    <div className="actions">
      <button type="button" onClick={() => onAction('attempt')} disabled={disabled}>
        {phrases.openAttempt}
      </button>
      <button type="button" className="primary" onClick={() => onAction('releaseA')}>
        {`${phrases.release} A`}
      </button>
      <button type="button" onClick={() => onAction('releaseB')}>
        {`${phrases.release} B`}
      </button>
      <button type="button" onClick={() => onAction('reconcile')}>
        {phrases.reconcile}
      </button>
    </div>
  )
}

function OrderPanel({
  order,
  phrases,
  language,
  onAction,
}: {
  order: OrderView
  phrases: Phrases
  language: string
  onAction: (action: MerchantAction) => void
}) {
  const stage = stageLabel(phrases, order.stage, order.status === 'PAID')
  const unit = order.targetAssetLabel.split(':')[0]
  return (
    <section className="card" aria-labelledby="order-title">
      <h2 id="order-title">{order.bookingRef}</h2>
      <StatusLine stage={stage} />
      <p className="money total">
        {`${formatAmount(order.settledAmount, language)} / ${formatAmount(order.targetTotalAmount, language)} ${unit}`}
      </p>
      <PlanRows order={order} phrases={phrases} language={language} />
      <Actions disabled={order.stage !== undefined} phrases={phrases} onAction={onAction} />
      {order.receipt ? (
        <ReceiptCard receipt={order.receipt} phrases={phrases} language={language} />
      ) : null}
    </section>
  )
}

export function MerchantConsole({ phrases, language }: MerchantConsoleProps) {
  const [draft, setDraft] = useState<OrderDraft>({
    key: 'pactpay-dev-merchant',
    destination: '',
    issuer: '',
    assetCode: 'PPUSD',
  })
  const merchant = useMerchantOrder()
  const order = useOrderStream(merchant.orderId)
  return (
    <div className="sheet">
      <div>
        <OrderForm
          draft={draft}
          phrases={phrases}
          message={merchant.message}
          onChange={setDraft}
          onSubmit={() => merchant.create(draft)}
        />
        <InviteList invites={merchant.invites} phrases={phrases} origin={window.location.origin} />
      </div>
      <div>
        {order ? (
          <OrderPanel order={order} phrases={phrases} language={language} onAction={merchant.act} />
        ) : null}
      </div>
    </div>
  )
}
