import { useState } from 'react'
import type { DrawQr, QrDrawing } from '../../contracts/qr.ts'
import type { OrderView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'
import { Avatar } from './Avatar.tsx'

type Invite = Readonly<{ participantId: string; code: string }>
type InviteRowProps = { name: string; link: string; phrases: Phrases; drawQr: DrawQr }

function QrCode({ drawing, label }: { drawing: QrDrawing; label: string }) {
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${drawing.size} ${drawing.size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <path d={drawing.path} />
    </svg>
  )
}

function InviteRow({ name, link, phrases, drawQr }: InviteRowProps) {
  const [note, setNote] = useState('')
  const [drawing, setDrawing] = useState<QrDrawing>()
  const copyLink = () =>
    navigator.clipboard.writeText(link).then(
      () => setNote(phrases.copied),
      () => setNote(phrases.copyFailed),
    )
  const toggleQr = async () => setDrawing(drawing ? undefined : await drawQr(link))
  return (
    <>
      <span className="address inviteLink">{link}</span>
      <div className="actions">
        <button type="button" onClick={() => void copyLink()}>
          {`${phrases.copyLink}: ${name}`}
        </button>
        <button type="button" aria-expanded={drawing !== undefined} onClick={() => void toggleQr()}>
          {`${phrases.qrCode}: ${name}`}
        </button>
      </div>
      <p className="note" role="status">
        {note}
      </p>
      {drawing ? <QrCode drawing={drawing} label={`${phrases.qrCode}: ${name}`} /> : null}
    </>
  )
}

export type InviteListProps = {
  invites: readonly Invite[]
  order: OrderView | undefined
  phrases: Phrases
  origin: string
  drawQr: DrawQr
}

export function InviteList({ invites, order, phrases, origin, drawQr }: InviteListProps) {
  if (invites.length === 0) return null
  return (
    <section className="card">
      <h2>{phrases.invites}</h2>
      <p className="note">{phrases.invitesNote}</p>
      <ul className="roster invites">
        {invites.map(({ participantId, code }) => {
          const seat = order?.participants.findIndex((entry) => entry.id === participantId) ?? 0
          const guest = order?.participants[seat]
          const name = guest?.displayName ?? participantId
          const link = `${origin}/#code=${encodeURIComponent(code)}`
          return (
            <li key={participantId}>
              <span className="person">
                <Avatar seat={seat} />
                <strong>{name}</strong>
                {guest?.address ? <span className="note">{phrases.joined}</span> : null}
              </span>
              {guest?.address ? null : (
                <InviteRow name={name} link={link} phrases={phrases} drawQr={drawQr} />
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
