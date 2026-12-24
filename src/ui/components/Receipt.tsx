import type { ReceiptView } from '../../contracts/view.ts'
import type { Language, Phrases } from '../copy.ts'
import { formatAmount, unitOf } from '../format.ts'
import { FactRow } from './Facts.tsx'

export function ReceiptCard({
  receipt,
  phrases,
  language,
}: {
  receipt: ReceiptView
  phrases: Phrases
  language: Language
}) {
  return (
    <section className="card" aria-labelledby="receipt-title">
      <h2 id="receipt-title">{phrases.receipt}</h2>
      <p className="money total">
        {`${formatAmount(receipt.creditedAmount, language)} ${unitOf(receipt.assetLabel)}`}
      </p>
      <dl className="facts">
        <FactRow label={phrases.network} value={receipt.network} />
        <FactRow label={phrases.recipient} value={receipt.destination} mono />
        <FactRow label={phrases.receiptHash} value={receipt.transactionHash} mono />
        <FactRow label={phrases.receiptLedger} value={String(receipt.ledgerSequence)} />
      </dl>
      {receipt.explorerUrl ? (
        <a href={receipt.explorerUrl} target="_blank" rel="noreferrer noopener">
          {phrases.openExplorer}
        </a>
      ) : null}
    </section>
  )
}
