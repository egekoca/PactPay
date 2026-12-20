import type { ReceiptView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'
import { formatAmount } from '../format.ts'
import { FactRow } from './Facts.tsx'

export function ReceiptCard({
  receipt,
  phrases,
  language,
}: {
  receipt: ReceiptView
  phrases: Phrases
  language: string
}) {
  return (
    <section className="card" aria-labelledby="receipt-title">
      <h2 id="receipt-title">{phrases.receipt}</h2>
      <p className="money total">
        {`${formatAmount(receipt.creditedAmount, language)} ${receipt.assetLabel.split(':')[0]}`}
      </p>
      <dl className="facts">
        <FactRow label={phrases.network} value={receipt.network} />
        <FactRow label={phrases.recipient} value={receipt.destination} mono />
        <FactRow label={phrases.receiptHash} value={receipt.transactionHash} mono />
        <FactRow label={phrases.receiptLedger} value={String(receipt.ledgerSequence)} />
      </dl>
      {receipt.explorerUrl ? (
        <a href={receipt.explorerUrl} target="_blank" rel="noreferrer noopener">
          {receipt.explorerUrl}
        </a>
      ) : null}
    </section>
  )
}
