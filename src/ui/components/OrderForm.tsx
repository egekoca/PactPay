import type { Phrases } from '../copy.ts'

export type OrderDraft = Readonly<{
  key: string
  destination: string
  issuer: string
  assetCode: string
}>

export type OrderFormProps = {
  draft: OrderDraft
  phrases: Phrases
  message: string
  onChange: (next: OrderDraft) => void
  onSubmit: () => void
  onTrial: () => void
}

export function OrderForm({
  draft,
  phrases,
  message,
  onChange,
  onSubmit,
  onTrial,
}: OrderFormProps) {
  const field = (key: keyof OrderDraft) => (event: { target: { value: string } }) =>
    onChange({ ...draft, [key]: event.target.value.trim() })
  return (
    <section className="card">
      <h1>{phrases.merchantConsole}</h1>
      <p className="note">{phrases.consoleHelp}</p>
      <button type="button" onClick={onTrial}>
        {phrases.tryNow}
      </button>
      <label htmlFor="merchant-key">{phrases.merchantKey}</label>
      <input id="merchant-key" type="password" value={draft.key} onChange={field('key')} />
      <label htmlFor="destination">{phrases.recipient}</label>
      <input
        id="destination"
        value={draft.destination}
        placeholder="G..."
        onChange={field('destination')}
      />
      <label htmlFor="issuer">{phrases.issuer}</label>
      <input id="issuer" value={draft.issuer} placeholder="G..." onChange={field('issuer')} />
      <label htmlFor="asset-code">{phrases.assetCode}</label>
      <input id="asset-code" value={draft.assetCode} onChange={field('assetCode')} />
      <button type="button" className="primary" onClick={onSubmit}>
        {phrases.openOrder}
      </button>
      {message ? (
        <p className="status" data-kind="failed" role="alert">
          {message}
        </p>
      ) : null}
    </section>
  )
}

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
