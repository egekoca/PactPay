import type { ReactNode } from 'react'
import { circleUsdcIssuer } from '../../contracts/tokens.ts'
import type { Phrases } from '../copy.ts'
import { addGuest, maxGuests, nativeCode, type OrderDraft, removeGuest } from '../orderDraft.ts'
import { Avatar } from './Avatar.tsx'
import { KindPicker } from './Booking.tsx'
import { Failure } from './Failure.tsx'
import { isCircleUsdc, isNative } from './OrderPreview.tsx'
import { TokenIcon } from './Token.tsx'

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

function TokenPicker({ draft, phrases, onChange }: FieldsProps) {
  const usdc = { assetCode: 'USDC', issuer: circleUsdcIssuer.TESTNET }
  const options = [
    { name: nativeCode, asset: nativeCode, on: isNative(draft), pick: { assetCode: nativeCode } },
    { name: 'USDC', asset: `USDC:${usdc.issuer}`, on: isCircleUsdc(draft), pick: usdc },
    {
      name: phrases.tokenOther,
      asset: '?',
      on: !isNative(draft) && !isCircleUsdc(draft),
      pick: { assetCode: '', issuer: '' },
    },
  ]
  return (
    <fieldset className="choices">
      <legend>{phrases.token}</legend>
      <div className="tokenChoices">
        {options.map(({ name, asset, on, pick }) => (
          <label className="tile tokenTile" key={asset}>
            <input
              type="radio"
              name="token"
              checked={on}
              onChange={() => onChange({ ...draft, ...pick })}
            />
            <TokenIcon asset={asset} network="TESTNET" />
            <span>{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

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
      <TokenPicker draft={draft} phrases={phrases} onChange={onChange} />
      {isCircleUsdc(draft) ? <p className="note">{phrases.usdcHelp}</p> : null}
      {isNative(draft) || isCircleUsdc(draft) ? null : (
        <>
          <label htmlFor="asset-code">{phrases.assetCode}</label>
          <input id="asset-code" value={draft.assetCode} onChange={field('assetCode')} />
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
          <Avatar seat={index} />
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
      <KindPicker
        kind={draft.kind}
        phrases={phrases}
        onKind={(kind) => onChange({ ...draft, kind })}
      />
      {props.testAccount}
      <PaymentFields {...fields} />
      <GuestFields {...fields} />
      <PlanFields {...fields} />
      <details className="technical">
        <summary>{phrases.advanced}</summary>
        <label htmlFor="merchant-key">{phrases.merchantKey}</label>
        <input
          id="merchant-key"
          type="password"
          value={props.merchantKey}
          onChange={(event) => props.onKey(event.target.value.trim())}
        />
      </details>
      <button type="button" className="primary" disabled={busy} onClick={props.onSubmit}>
        {phrases.openOrder}
      </button>
      <Failure message={props.message} />
    </section>
  )
}
