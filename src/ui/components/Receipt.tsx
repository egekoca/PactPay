import { PactPayLogo } from '../../brand/PactPayLogo.tsx'
import type { OrderView, ReceiptView } from '../../contracts/view.ts'
import { kindOf } from '../bookingKind.ts'
import type { Language, Phrases } from '../copy.ts'
import { momentLabel, shortAddress } from '../format.ts'
import { settlementLines } from '../settlementLines.ts'
import { Avatar } from './Avatar.tsx'
import { BookingArt, kindName } from './Booking.tsx'
import { FactRow } from './Facts.tsx'
import { Money } from './Token.tsx'

type ReceiptProps = { order: OrderView; phrases: Phrases; language: Language }
type PaidProps = ReceiptProps & { receipt: ReceiptView }

function InvoiceHead({ order, receipt, phrases, language }: PaidProps) {
  const refunded = order.refund?.state === 'CONFIRMED'
  return (
    <>
      <header className="invoiceHead">
        <PactPayLogo width={132} decorative />
        <span className="stamp" data-refunded={refunded}>
          {refunded ? phrases.refunded : phrases.paid}
        </span>
      </header>
      <h2 id="receipt-title">{phrases.receipt}</h2>
      <div className="invoiceFor">
        <BookingArt kind={kindOf(order.bookingRef)} shape="thumb" />
        <dl>
          <dt>{kindName(kindOf(order.bookingRef), phrases)}</dt>
          <dd>{`${phrases.receiptNumber} ${order.bookingRef}`}</dd>
          <dd>{`${phrases.receiptDate} ${momentLabel(receipt.confirmedAtSeconds, language)}`}</dd>
        </dl>
      </div>
    </>
  )
}

function InvoiceLines({ order, receipt, phrases, language }: PaidProps) {
  const money = { asset: receipt.assetLabel, network: receipt.network, language }
  return (
    <table className="lines">
      <thead>
        <tr>
          <th scope="col">{phrases.payer}</th>
          <th scope="col">{phrases.share}</th>
        </tr>
      </thead>
      <tbody>
        {settlementLines(order).map((line) => (
          <tr key={line.id}>
            <td>
              <span className="person">
                <Avatar seat={line.seat} />
                <span>
                  <strong>{line.name}</strong>
                  {line.address ? (
                    <span className="address">{shortAddress(line.address)}</span>
                  ) : null}
                </span>
              </span>
            </td>
            <td>
              <Money amount={line.amount} {...money} />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{phrases.total}</th>
          <td>
            <Money amount={receipt.creditedAmount} {...money} />
          </td>
        </tr>
      </tfoot>
    </table>
  )
}

export function ReceiptCard({ order, phrases, language }: ReceiptProps) {
  const { receipt } = order
  if (!receipt) return null
  return (
    <section className="card invoice" aria-labelledby="receipt-title">
      <InvoiceHead order={order} receipt={receipt} phrases={phrases} language={language} />
      <InvoiceLines order={order} receipt={receipt} phrases={phrases} language={language} />
      <dl className="facts">
        <FactRow label={phrases.recipient} value={receipt.destination} mono />
        <FactRow label={phrases.settledPlan} value={`Plan ${receipt.variant}`} />
        <FactRow label={phrases.network} value={receipt.network} />
        <FactRow label={phrases.receiptLedger} value={String(receipt.ledgerSequence)} />
        <FactRow label={phrases.receiptHash} value={receipt.transactionHash} mono />
      </dl>
      <div className="actions">
        {receipt.explorerUrl ? (
          <a href={receipt.explorerUrl} target="_blank" rel="noreferrer noopener">
            {phrases.openExplorer}
          </a>
        ) : null}
        <button type="button" onClick={() => window.print()}>
          {phrases.print}
        </button>
      </div>
      <p className="note">{phrases.receiptNote}</p>
    </section>
  )
}
