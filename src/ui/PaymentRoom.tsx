import type { WalletSigner } from '../contracts/wallet.ts'
import type { Api } from './api.ts'
import { Failure } from './components/Failure.tsx'
import { PlanCard } from './components/PlanCard.tsx'
import { ReceiptCard } from './components/Receipt.tsx'
import { Roster, Totals } from './components/Roster.tsx'
import { StatusLine, stageLabel } from './components/Status.tsx'
import type { Language, Phrases } from './copy.ts'
import { shortAddress } from './format.ts'
import { useOrderStream } from './useOrderStream.ts'
import { type Signing, useSigning } from './useSigning.ts'

export type PaymentRoomProps = {
  api: Api
  orderId: string
  participantId: string
  phrases: Phrases
  language: Language
  wallet: WalletSigner
}

function WalletPanel({ signing, phrases }: { signing: Signing; phrases: Phrases }) {
  return (
    <section className="card">
      <h2>{phrases.yourShare}</h2>
      {signing.connection ? (
        <p className="address">
          {phrases.connected} · {shortAddress(signing.connection.address)}
        </p>
      ) : (
        <button type="button" className="primary" onClick={signing.connect}>
          {phrases.connectWallet}
        </button>
      )}
      <Failure message={signing.message} />
    </section>
  )
}

export function PaymentRoom({
  api,
  orderId,
  participantId,
  phrases,
  language,
  wallet,
}: PaymentRoomProps) {
  const order = useOrderStream(api, orderId)
  const signing = useSigning({ api, orderId, participantId, wallet, phrases })
  if (!order) return <p className="note">{phrases.loading}</p>
  const observing = order.viewerRole === 'observer'
  const stage = stageLabel(phrases, order.stage, order.status === 'PAID')
  return (
    <div className="sheet">
      <div>
        <header className="card">
          <h1>{order.bookingRef}</h1>
          <StatusLine stage={stage} />
          {order.stage === 'UNKNOWN' ? <p className="note">{phrases.unknownOutcome}</p> : null}
          <Totals order={order} phrases={phrases} language={language} />
        </header>
        <Roster order={order} phrases={phrases} />
        {order.receipt ? (
          <ReceiptCard receipt={order.receipt} phrases={phrases} language={language} />
        ) : null}
      </div>
      <div>
        {observing ? (
          <section className="card">
            <p className="status" data-kind="waiting">
              {phrases.observing}
            </p>
          </section>
        ) : (
          <WalletPanel signing={signing} phrases={phrases} />
        )}
        {order.plans.map((plan) => (
          <PlanCard
            key={plan.variant}
            order={order}
            plan={plan}
            phrases={phrases}
            language={language}
            viewerId={order.viewerId}
            busy={signing.busy}
            onSign={signing.sign}
          />
        ))}
      </div>
    </div>
  )
}
