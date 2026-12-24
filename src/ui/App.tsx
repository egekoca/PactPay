import { useEffect, useState } from 'react'
import { PactPayLogo } from '../brand/PactPayLogo.tsx'
import type { EvidenceCheck } from '../contracts/evidence.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import { Evidence } from './components/Evidence.tsx'
import { FlowHero } from './components/FlowHero.tsx'
import { copy, type Language, type Phrases } from './copy.ts'
import { MerchantConsole } from './MerchantConsole.tsx'
import { PaymentRoom } from './PaymentRoom.tsx'
import { records } from './records.ts'
import { useEntry } from './useEntry.ts'
import { useNarrowViewport } from './useViewport.ts'
import '../../design/pactpay.css'
import './app.css'

export type AppProps = {
  check: EvidenceCheck
  wallet: WalletSigner
  initialCode: string | undefined
}

function LanguageSwitch({
  language,
  onChange,
}: {
  language: Language
  onChange: (next: Language) => void
}) {
  return (
    <fieldset className="lang" aria-label="Language">
      {(['tr', 'en'] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={language === option}
          onClick={() => onChange(option)}
        >
          {option.toUpperCase()}
        </button>
      ))}
    </fieldset>
  )
}

function JoinForm({
  phrases,
  onJoin,
  onExample,
  demoOrderId,
  message,
}: {
  phrases: Phrases
  onJoin: (code: string) => void
  onExample: () => void
  demoOrderId: string | undefined
  message: string
}) {
  const [code, setCode] = useState('')
  return (
    <section className="card">
      <h2>{phrases.joinWithCode}</h2>
      <label htmlFor="invite-code">{phrases.inviteCodeLabel}</label>
      <input
        id="invite-code"
        value={code}
        onChange={(event) => setCode(event.target.value.trim())}
      />
      <button type="button" className="primary" onClick={() => onJoin(code)}>
        {phrases.join}
      </button>
      {demoOrderId ? (
        <>
          <button type="button" className="ghost" onClick={onExample}>
            {phrases.openExample}
          </button>
          <p className="note">{phrases.exampleNote}</p>
        </>
      ) : null}
      {message ? (
        <p className="status" data-kind="failed" role="alert">
          {message}
        </p>
      ) : null}
    </section>
  )
}

function JoinScreen({
  check,
  phrases,
  language,
  onJoin,
  onExample,
  demoOrderId,
  message,
}: {
  phrases: Phrases
  check: EvidenceCheck
  language: Language
  onJoin: (code: string) => void
  onExample: () => void
  demoOrderId: string | undefined
  message: string
}) {
  const [variant, setVariant] = useState<'A' | 'B'>('A')
  const record = records[variant]
  const nodes = Array.from({ length: record.payers }, (_, index) => ({
    id: String(index),
    label: String(index + 1),
    amount: record.share,
    source: `Plan ${variant}`,
  }))
  return (
    <>
      <FlowHero
        phrases={phrases}
        language={language}
        unit="PPUSD"
        total="300"
        nodes={nodes}
        settled={false}
      />
      <div className="sheet joinSheet">
        <JoinForm
          phrases={phrases}
          onJoin={onJoin}
          onExample={onExample}
          demoOrderId={demoOrderId}
          message={message}
        />
        <Evidence
          variant={variant}
          onVariant={setVariant}
          check={check}
          phrases={phrases}
          language={language}
        />
      </div>
    </>
  )
}

function TopBar({
  phrases,
  narrow,
  merchant,
  onMerchant,
  language,
  onLanguage,
}: {
  phrases: Phrases
  narrow: boolean
  merchant: boolean
  onMerchant: () => void
  language: Language
  onLanguage: (next: Language) => void
}) {
  return (
    <header className="bar">
      <PactPayLogo surface="dark" width={narrow ? 138 : 161} decorative={false} />
      <p className="note">{phrases.brandTagline}</p>
      <div className="bar-actions">
        <button type="button" aria-pressed={merchant} onClick={onMerchant}>
          {merchant ? phrases.room : phrases.merchantConsole}
        </button>
        <LanguageSwitch language={language} onChange={onLanguage} />
      </div>
    </header>
  )
}

export function App({ wallet, initialCode, check }: AppProps) {
  const [language, setLanguage] = useState<Language>('tr')
  const [merchant, setMerchant] = useState(false)
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])
  const narrow = useNarrowViewport()
  const phrases = copy[language]
  const entry = useEntry(initialCode)

  return (
    <div className="pp">
      <TopBar
        phrases={phrases}
        narrow={narrow}
        merchant={merchant}
        onMerchant={() => setMerchant(!merchant)}
        language={language}
        onLanguage={setLanguage}
      />
      <main>
        {merchant ? (
          <MerchantConsole phrases={phrases} language={language} />
        ) : entry.room ? (
          <PaymentRoom
            orderId={entry.room.orderId}
            participantId={entry.room.participantId}
            phrases={phrases}
            language={language}
            wallet={wallet}
          />
        ) : (
          <JoinScreen
            check={check}
            phrases={phrases}
            language={language}
            onJoin={entry.join}
            onExample={entry.observe}
            demoOrderId={entry.demoOrderId}
            message={entry.message}
          />
        )}
      </main>
    </div>
  )
}
