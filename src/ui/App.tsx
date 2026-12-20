import { useCallback, useEffect, useState } from 'react'
import { PactPayLogo } from '../brand/PactPayLogo.tsx'
import type { WalletSigner } from '../contracts/wallet.ts'
import { api } from './api.ts'
import { FlowHero } from './components/FlowHero.tsx'
import { copy, type Language, type Phrases } from './copy.ts'
import { MerchantConsole } from './MerchantConsole.tsx'
import { PaymentRoom } from './PaymentRoom.tsx'
import { useNarrowViewport } from './useViewport.ts'
import '../../design/pactpay.css'
import './app.css'

export type AppProps = { wallet: WalletSigner; initialCode: string | undefined }
type Membership = Readonly<{ orderId: string; participantId: string }>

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
  message,
}: {
  phrases: Phrases
  onJoin: (code: string) => void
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
  message,
}: {
  phrases: Phrases
  language: string
  onJoin: (code: string) => void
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
        <JoinForm phrases={phrases} onJoin={onJoin} message={message} />
      </div>
    </>
  )
}

export function App({ wallet, initialCode }: AppProps) {
  const [language, setLanguage] = useState<Language>('tr')
  const [membership, setMembership] = useState<Membership | undefined>(undefined)
  const [message, setMessage] = useState('')
  const [merchant, setMerchant] = useState(false)
  const narrow = useNarrowViewport()
  const phrases = copy[language]

  const join = useCallback(async (code: string) => {
    setMessage('')
    const result = await api.redeemInvite(code)
    if (!result.ok) {
      setMessage(result.error.detail)
      return
    }
    setMembership(result.value)
  }, [])

  useEffect(() => {
    if (initialCode) void join(initialCode)
  }, [initialCode, join])

  return (
    <div className="pp">
      <header className="bar">
        <PactPayLogo surface="dark" width={narrow ? 138 : 161} decorative={false} />
        <p className="note">{phrases.brandTagline}</p>
        <div className="bar-actions">
          <button type="button" aria-pressed={merchant} onClick={() => setMerchant(!merchant)}>
            {merchant ? phrases.room : phrases.merchantConsole}
          </button>
          <LanguageSwitch language={language} onChange={setLanguage} />
        </div>
      </header>
      <main>
        {merchant ? (
          <MerchantConsole phrases={phrases} language={language} />
        ) : membership ? (
          <PaymentRoom
            orderId={membership.orderId}
            participantId={membership.participantId}
            phrases={phrases}
            language={language}
            wallet={wallet}
          />
        ) : (
          <JoinScreen
            phrases={phrases}
            language={language}
            onJoin={(code) => void join(code)}
            message={message}
          />
        )}
      </main>
    </div>
  )
}
