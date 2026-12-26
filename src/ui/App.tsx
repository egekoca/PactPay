import { useEffect, useState } from 'react'
import { PactPayLogo } from '../brand/PactPayLogo.tsx'
import type { EvidenceCheck } from '../contracts/evidence.ts'
import type { DrawQr } from '../contracts/qr.ts'
import type { FundTestAccount, OpenTestMerchant, OpenTrialWallets } from '../contracts/trial.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import type { BookingKind } from './bookingKind.ts'
import { KindShelf } from './components/Booking.tsx'
import { Evidence } from './components/Evidence.tsx'
import { Failure } from './components/Failure.tsx'
import { FlowHero } from './components/FlowHero.tsx'
import { copy, type Language, type Phrases } from './copy.ts'
import { MerchantConsole } from './MerchantConsole.tsx'
import { PaymentRoom } from './PaymentRoom.tsx'
import { records } from './records.ts'
import { Trial } from './Trial.tsx'
import { useEntry } from './useEntry.ts'
import { useNarrowViewport } from './useViewport.ts'
import '../../design/pactpay.css'
import './app.css'
import './visuals.css'

export type AppProps = {
  openTrialWallets: OpenTrialWallets
  fundTestAccount: FundTestAccount
  openTestMerchant: OpenTestMerchant
  drawQr: DrawQr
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
  onTrial,
  onExample,
  demoOrderId,
  message,
}: {
  phrases: Phrases
  onJoin: (code: string) => void
  onTrial: () => void
  onExample: () => void
  demoOrderId: string | undefined
  message: string
}) {
  const [code, setCode] = useState('')
  return (
    <section className="card">
      <button type="button" className="primary" onClick={onTrial}>
        {phrases.tryNow}
      </button>
      <p className="note">{phrases.tryNote}</p>
      <h2>{phrases.joinWithCode}</h2>
      <label htmlFor="invite-code">{phrases.inviteCodeLabel}</label>
      <input
        id="invite-code"
        value={code}
        onChange={(event) => setCode(event.target.value.trim())}
      />
      <button type="button" onClick={() => onJoin(code)}>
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
      <Failure message={message} />
    </section>
  )
}

function JoinScreen({
  check,
  phrases,
  language,
  onJoin,
  onTrial,
  onExample,
  onKind,
  demoOrderId,
  message,
}: {
  phrases: Phrases
  check: EvidenceCheck
  language: Language
  onKind: (kind: BookingKind) => void
  onJoin: (code: string) => void
  onTrial: () => void
  onExample: () => void
  demoOrderId: string | undefined
  message: string
}) {
  const [variant, setVariant] = useState<'A' | 'B'>('A')
  const record = records[variant]
  const nodes = Array.from({ length: record.payers }, (_, index) => ({
    id: String(index),
    seat: index,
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
      <KindShelf phrases={phrases} onKind={onKind} />
      <div className="sheet joinSheet">
        <JoinForm
          phrases={phrases}
          onJoin={onJoin}
          onTrial={onTrial}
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
  away,
  onMerchant,
  language,
  onLanguage,
}: {
  phrases: Phrases
  narrow: boolean
  merchant: boolean
  away: boolean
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
          {away ? phrases.room : phrases.merchantConsole}
        </button>
        <LanguageSwitch language={language} onChange={onLanguage} />
      </div>
    </header>
  )
}

type Screen = 'room' | 'merchant' | 'trial'
const initialScreen = (): Screen => (window.location.hash === '#try' ? 'trial' : 'room')
const initialLanguage = (): Language => (navigator.language.startsWith('tr') ? 'tr' : 'en')

type ScreensProps = AppProps & {
  screen: Screen
  language: Language
  phrases: Phrases
  onTrial: () => void
  kind: BookingKind
  onKind: (kind: BookingKind) => void
}

function Screens({
  wallet,
  initialCode,
  check,
  openTrialWallets,
  openTestMerchant,
  drawQr,
  fundTestAccount,
  screen,
  language,
  phrases,
  onTrial,
  kind,
  onKind,
}: ScreensProps) {
  const entry = useEntry(initialCode)
  if (screen === 'trial')
    return <Trial language={language} phrases={phrases} openWallets={openTrialWallets} />
  if (screen === 'merchant')
    return (
      <MerchantConsole
        phrases={phrases}
        language={language}
        fundTestAccount={fundTestAccount}
        openTestMerchant={openTestMerchant}
        drawQr={drawQr}
        wallet={wallet}
        onTrial={onTrial}
        initialKind={kind}
      />
    )
  if (entry.room)
    return (
      <PaymentRoom
        api={entry.room.api}
        orderId={entry.room.orderId}
        participantId={entry.room.participantId}
        phrases={phrases}
        language={language}
        wallet={wallet}
        fundTestAccount={fundTestAccount}
      />
    )
  return (
    <JoinScreen
      check={check}
      phrases={phrases}
      language={language}
      onJoin={entry.join}
      onTrial={onTrial}
      onExample={entry.observe}
      onKind={onKind}
      demoOrderId={entry.demoOrderId}
      message={entry.message}
    />
  )
}

export function App(props: AppProps) {
  const [language, setLanguage] = useState<Language>(initialLanguage)
  const [screen, setScreen] = useState<Screen>(initialScreen)
  const [kind, setKind] = useState<BookingKind>('stay')
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])
  const narrow = useNarrowViewport()
  const phrases = copy[language]

  return (
    <div className="pp">
      <TopBar
        phrases={phrases}
        narrow={narrow}
        merchant={screen === 'merchant'}
        away={screen !== 'room'}
        onMerchant={() => setScreen(screen === 'room' ? 'merchant' : 'room')}
        language={language}
        onLanguage={setLanguage}
      />
      <main>
        <Screens
          {...props}
          screen={screen}
          language={language}
          phrases={phrases}
          onTrial={() => setScreen('trial')}
          kind={kind}
          onKind={(next) => {
            setKind(next)
            setScreen('merchant')
            window.scrollTo(0, 0)
          }}
        />
      </main>
    </div>
  )
}
