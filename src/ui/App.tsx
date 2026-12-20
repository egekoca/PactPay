import { useState } from 'react'
import { PactPayLogo } from '../brand/PactPayLogo.tsx'
import type { WalletSigner } from '../contracts/wallet.ts'
import { FlowHero } from './components/FlowHero.tsx'
import { copy, type Language, type Phrases } from './copy.ts'
import { MerchantConsole } from './MerchantConsole.tsx'
import { PaymentRoom } from './PaymentRoom.tsx'
import { useEntry } from './useEntry.ts'
import { useNarrowViewport } from './useViewport.ts'
import '../../design/pactpay.css'
import './app.css'

export type AppProps = { wallet: WalletSigner; initialCode: string | undefined }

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
      <h1>{phrases.joinWithCode}</h1>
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

const demoNodes = (phrases: Phrases) => [
  { id: 'a', label: 'A', amount: '100', source: phrases.direct },
  { id: 'b', label: 'B', amount: '100', source: phrases.converts },
  { id: 'c', label: 'C', amount: '100', source: phrases.direct },
]

function JoinScreen({
  phrases,
  language,
  onJoin,
  onExample,
  demoOrderId,
  message,
}: {
  phrases: Phrases
  language: string
  onJoin: (code: string) => void
  onExample: () => void
  demoOrderId: string | undefined
  message: string
}) {
  return (
    <>
      <FlowHero
        phrases={phrases}
        language={language}
        unit="USDC"
        total="300"
        nodes={demoNodes(phrases)}
        settled={false}
      />
      <div className="sheet">
        <JoinForm
          phrases={phrases}
          onJoin={onJoin}
          onExample={onExample}
          demoOrderId={demoOrderId}
          message={message}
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

export function App({ wallet, initialCode }: AppProps) {
  const [language, setLanguage] = useState<Language>('tr')
  const [merchant, setMerchant] = useState(false)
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
