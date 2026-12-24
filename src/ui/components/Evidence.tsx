import { useState } from 'react'
import type { EvidenceCheck, EvidenceResult, TestnetRecord } from '../../contracts/evidence.ts'
import type { Language, Phrases } from '../copy.ts'
import { evidenceCopy } from '../evidenceCopy.ts'
import { records } from '../records.ts'
import { FactRow } from './Facts.tsx'

type Props = { language: Language; phrases: Phrases; check: EvidenceCheck }
function RecordDetails({ record, language, phrases, check }: Props & { record: TestnetRecord }) {
  const [status, setStatus] = useState<EvidenceResult | 'checking'>()
  const text = evidenceCopy[language]
  async function verify() {
    setStatus('checking')
    setStatus(await check(record))
  }
  return (
    <>
      <details>
        <summary>{text.details}</summary>
        <dl className="facts">
          <FactRow label={phrases.network} value="Stellar Testnet" />
          <FactRow label={phrases.receiptLedger} value={String(record.ledger)} />
          <FactRow label={phrases.receiptHash} value={record.hash} mono />
          <FactRow label={phrases.recipient} value={record.recipient} mono />
          <FactRow label={phrases.asset} value={`PPUSD:${record.issuer}`} mono />
          <FactRow label={phrases.channel} value={record.channel} mono />
        </dl>
      </details>
      <div className="actions">
        <button type="button" onClick={verify} disabled={status === 'checking'}>
          {text.verify}
        </button>
        <a
          href={`https://stellar.expert/explorer/testnet/tx/${record.hash}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {text.explorer}
        </a>
      </div>
      <div role="status" className="note">
        {status ? text[status] : null}
      </div>
    </>
  )
}

export function Evidence({
  variant,
  onVariant,
  ...props
}: Props & { variant: 'A' | 'B'; onVariant: (plan: 'A' | 'B') => void }) {
  const text = evidenceCopy[props.language]
  return (
    <section className="card evidence" aria-labelledby="evidence-title">
      <h2 id="evidence-title">{text.title}</h2>
      <div className="variants">
        {(['A', 'B'] as const).map((plan) => (
          <button
            type="button"
            key={plan}
            aria-pressed={plan === variant}
            onClick={() => onVariant(plan)}
          >
            Plan {plan}
            <span>{`${records[plan].payers} × ${records[plan].share} PPUSD`}</span>
          </button>
        ))}
      </div>
      <p aria-live="polite">{text[variant]}</p>
      <p className="note">{text.scope}</p>
      <RecordDetails key={variant} record={records[variant]} {...props} />
    </section>
  )
}
