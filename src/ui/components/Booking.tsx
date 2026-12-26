import { type BookingKind, bookingKinds, kindOf } from '../bookingKind.ts'
import type { Phrases } from '../copy.ts'

export function kindName(kind: BookingKind, phrases: Phrases): string {
  const names: Readonly<Record<BookingKind, string>> = {
    stay: phrases.kindStay,
    rent: phrases.kindRent,
    trip: phrases.kindTrip,
    dinner: phrases.kindDinner,
    event: phrases.kindEvent,
    other: phrases.kindOther,
  }
  return names[kind]
}

type ArtProps = { kind: BookingKind; shape: 'cover' | 'tileArt' | 'thumb' }

export function BookingArt({ kind, shape }: ArtProps) {
  return <img className={shape} src={`/art/${kind}.svg`} alt="" width={480} height={200} />
}

export function BookingTitle({
  bookingRef,
  phrases,
  level,
}: {
  bookingRef: string
  phrases: Phrases
  level: 'h1' | 'h2'
}) {
  const kind = kindOf(bookingRef)
  const Heading = level
  return (
    <>
      <BookingArt kind={kind} shape="cover" />
      <Heading className="bookingName">{kindName(kind, phrases)}</Heading>
      <p className="note bookingRef">{bookingRef}</p>
    </>
  )
}

export function KindShelf({
  phrases,
  onKind,
}: {
  phrases: Phrases
  onKind: (kind: BookingKind) => void
}) {
  return (
    <section className="shelf" aria-labelledby="shelf-title">
      <h2 id="shelf-title">{phrases.kindsTitle}</h2>
      <div className="tiles">
        {bookingKinds.map((kind) => (
          <button type="button" className="tile" key={kind} onClick={() => onKind(kind)}>
            <BookingArt kind={kind} shape="tileArt" />
            <span>{kindName(kind, phrases)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

export function KindPicker({
  kind,
  phrases,
  onKind,
}: {
  kind: BookingKind
  phrases: Phrases
  onKind: (kind: BookingKind) => void
}) {
  return (
    <fieldset className="choices">
      <legend>{phrases.bookingKind}</legend>
      <div className="tiles">
        {bookingKinds.map((entry) => (
          <label className="tile" key={entry}>
            <input
              type="radio"
              name="booking-kind"
              checked={entry === kind}
              onChange={() => onKind(entry)}
            />
            <BookingArt kind={entry} shape="tileArt" />
            <span>{kindName(entry, phrases)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
