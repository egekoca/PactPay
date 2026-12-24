import type { ReactNode } from 'react'
import type { Phrases } from '../copy.ts'
import { addGuest, maxGuests, nativeCode, type OrderDraft, removeGuest } from '../orderDraft.ts'
import { Failure } from './Failure.tsx'

type FieldsProps = {
  draft: OrderDraft
  phrases: Phrases
  onChange: (next: OrderDraft) => void
}
export type OrderFormProps = FieldsProps & {
  message: string
  busy: boolean
  testAccount: ReactNode
  merchantKey: string
  onKey: (key: string) => void
  onSubmit: () => void
  onTrial: () => void
}

const windowMinutes = [2, 10, 30, 60]

function PaymentFields({ draft, phrases, onChange }: FieldsProps) {
  const field =
    (key: 'destination' | 'issuer' | 'assetCode' | 'total') =>
    (event: { target: { value: string } }) =>
      onChange({ ...draft, [key]: event.target.value.trim() })
  return (
    <>
      <label htmlFor="destination">{phrases.recipient}</label>
      <input
        id="destination"
        value={draft.destination}
        placeholder="G..."
        onChange={field('destination')}
      />
      <label htmlFor="total">{phrases.groupTotal}</label>
      <input id="total" inputMode="decimal" value={draft.total} onChange={field('total')} />
      <label htmlFor="asset-code">{phrases.assetCode}</label>
      <input id="asset-code" value={draft.assetCode} onChange={field('assetCode')} />
      {draft.assetCode === nativeCode ? null : (
        <>
          <label htmlFor="issuer">{phrases.issuer}</label>
          <input id="issuer" value={draft.issuer} placeholder="G..." onChange={field('issuer')} />
        </>
      )}
    </>
  )
}

function GuestFields({ draft, phrases, onChange }: FieldsProps) {
  const rename = (id: string, name: string) =>
    onChange({
      ...draft,
      guests: draft.guests.map((guest) => (guest.id === id ? { id, name } : guest)),
    })
  return (
    <fieldset className="guests">
      <legend>{phrases.participants}</legend>
      {draft.guests.map((guest, index) => (
        <div className="guestRow" key={guest.id}>
          <input
            aria-label={`${phrases.guestName} ${index + 1}`}
            value={guest.name}
            maxLength={40}
            onChange={(event) => rename(guest.id, event.target.value)}
          />
          <button
            type="button"
            aria-label={`${phrases.remove}: ${guest.name || index + 1}`}
            disabled={draft.guests.length === 1}
            onClick={() => onChange(removeGuest(draft, guest.id))}
          >
            {phrases.remove}
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={draft.guests.length >= maxGuests}
        onClick={() => onChange(addGuest(draft))}
      >
        {phrases.addGuest}
      </button>
    </fieldset>
  )
}

function PlanFields({ draft, phrases, onChange }: FieldsProps) {
  return (
    <>
      <label htmlFor="leaver">{phrases.leaver}</label>
      <select
        id="leaver"
        value={draft.leaverId}
        onChange={(event) => onChange({ ...draft, leaverId: event.target.value })}
      >
        <option value="">{phrases.noBackup}</option>
        {draft.guests.map((guest, index) => (
          <option key={guest.id} value={guest.id}>
            {guest.name || `${phrases.guestName} ${index + 1}`}
          </option>
        ))}
      </select>
      <label htmlFor="main-window">{phrases.mainWindow}</label>
      <select
        id="main-window"
        value={draft.mainWindowSeconds}
        onChange={(event) => onChange({ ...draft, mainWindowSeconds: Number(event.target.value) })}
      >
        {windowMinutes.map((minutes) => (
          <option key={minutes} value={minutes * 60}>{`${minutes} ${phrases.minutes}`}</option>
        ))}
      </select>
    </>
  )
}

export function OrderForm(props: OrderFormProps) {
  const { draft, phrases, onChange, busy } = props
  const fields = { draft, phrases, onChange }
  return (
    <section className="card">
      <h1>{phrases.merchantConsole}</h1>
      <p className="note">{phrases.consoleHelp}</p>
      <button type="button" onClick={props.onTrial}>
        {phrases.tryNow}
      </button>
      {props.testAccount}
      <PaymentFields {...fields} />
      <GuestFields {...fields} />
      <PlanFields {...fields} />
      <label htmlFor="merchant-key">{phrases.merchantKey}</label>
      <input
        id="merchant-key"
        type="password"
        value={props.merchantKey}
        onChange={(event) => props.onKey(event.target.value.trim())}
      />
      <button type="button" className="primary" disabled={busy} onClick={props.onSubmit}>
        {phrases.openOrder}
      </button>
      <Failure message={props.message} />
    </section>
  )
}
