import { useState } from 'react'
import type { EvidenceCheck, EvidenceResult, TestnetRecord } from '../../contracts/evidence.ts'
import type { Language, Phrases } from '../copy.ts'
import { records } from '../records.ts'
import { FactRow } from './Facts.tsx'

const labels = {
  tr: {
    title: 'Testnet kayıtları',
    scope:
      '20 Aralık 2026 · Ayrı rezervasyonlar, betikle oluşturulan cüzdanlar ve değeri olmayan PPUSD test varlığı.',
    A: 'Üç cüzdandan 100’er PPUSD çekildi. İşletme 300 PPUSD aldı. Aynı siparişte ikinci tahsilat isteği reddedildi.',
    B: 'Plan A’nın süresi doldu. İki cüzdan 150’şer PPUSD için ayrı imza verdi. İşletme 300 PPUSD aldı. Üçüncü cüzdanın bakiyesi değişmedi.',
    details: 'İşlem ayrıntıları',
    verify: 'Horizon ile doğrula',
    explorer: 'Stellar Expert’te aç',
    checking: 'Ağ kaydı okunuyor…',
    matched: 'Defter, işlem, ücret kanalı, alıcı, varlık ve paylar Horizon kaydıyla eşleşti.',
    mismatch: 'Horizon verileri arşivle eşleşmedi.',
    unavailable: 'Ağ kaydı okunamadı. Yalnızca arşiv gösteriliyor.',
  },
  en: {
    title: 'Testnet records',
    scope:
      '20 December 2026 · Separate bookings, script-generated wallets and a test asset with no value.',
    A: 'Three wallets paid 100 PPUSD each. The merchant received 300 PPUSD. The API refused a second collection on this order.',
    B: 'Plan A expired. Two wallets signed separately for 150 PPUSD each. The merchant received 300 PPUSD. The third balance stayed unchanged.',
    details: 'Transaction details',
    verify: 'Check with Horizon',
    explorer: 'Open in Stellar Expert',
    checking: 'Reading network records…',
    matched: 'Ledger, transaction, fee channel, recipient, asset and shares match Horizon.',
    mismatch: 'Horizon data differs from the archive.',
    unavailable: 'Network record unavailable. Showing the archive only.',
  },
}

type Props = { language: Language; phrases: Phrases; check: EvidenceCheck }
function RecordDetails({ record, language, phrases, check }: Props & { record: TestnetRecord }) {
  const [status, setStatus] = useState<EvidenceResult | 'checking'>()
  const text = labels[language]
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
  const text = labels[props.language]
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
