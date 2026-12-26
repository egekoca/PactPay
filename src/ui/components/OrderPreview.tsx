import { circleUsdcIssuer } from '../../contracts/tokens.ts'
import type { Language, Phrases } from '../copy.ts'
import { nativeCode, type OrderDraft, splitEvenly } from '../orderDraft.ts'
import { Avatar } from './Avatar.tsx'
import { BookingArt, kindName } from './Booking.tsx'
import { Money } from './Token.tsx'

type PreviewProps = { draft: OrderDraft; phrases: Phrases; language: Language }

export const isNative = (draft: OrderDraft) => draft.assetCode === nativeCode
export const isCircleUsdc = (draft: OrderDraft) =>
  draft.assetCode === 'USDC' && draft.issuer === circleUsdcIssuer.TESTNET

function PlanShares({
  draft,
  language,
  leaverId,
  title,
}: Omit<PreviewProps, 'phrases'> & { leaverId: string; title: string }) {
  const payers = draft.guests.filter((guest) => guest.id !== leaverId)
  const shares = splitEvenly(draft.total, payers.length)
  const asset = isNative(draft) ? nativeCode : `${draft.assetCode}:${draft.issuer}`
  return (
    <>
      <h3>{title}</h3>
      <ul className="roster">
        {payers.map((guest, index) => {
          const seat = draft.guests.indexOf(guest)
          return (
            <li key={guest.id}>
              <span className="person">
                <Avatar seat={seat} />
                <strong>{guest.name || seat + 1}</strong>
              </span>
              <Money
                amount={shares[index] ?? '0'}
                asset={asset}
                network="TESTNET"
                language={language}
              />
            </li>
          )
        })}
      </ul>
    </>
  )
}

export function OrderPreview({ draft, phrases, language }: PreviewProps) {
  return (
    <section className="card preview" aria-labelledby="preview-title">
      <BookingArt kind={draft.kind} shape="cover" />
      <p className="note">{phrases.preview}</p>
      <h2 id="preview-title">{kindName(draft.kind, phrases)}</h2>
      <PlanShares draft={draft} language={language} leaverId="" title="Plan A" />
      {draft.leaverId ? (
        <PlanShares draft={draft} language={language} leaverId={draft.leaverId} title="Plan B" />
      ) : null}
    </section>
  )
}
