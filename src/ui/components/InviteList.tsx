import type { Phrases } from '../copy.ts'

export function InviteList({
  invites,
  phrases,
  origin,
}: {
  invites: readonly Readonly<{ participantId: string; code: string }>[]
  phrases: Phrases
  origin: string
}) {
  if (invites.length === 0) return null
  return (
    <section className="card">
      <h2>{phrases.joinWithCode}</h2>
      <ul className="roster">
        {invites.map((invite) => (
          <li key={invite.participantId}>
            <span>{invite.participantId}</span>
            <span className="address">{`${origin}/#code=${encodeURIComponent(invite.code)}`}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
