export const bookingKinds = ['stay', 'rent', 'trip', 'dinner', 'event', 'other'] as const
export type BookingKind = (typeof bookingKinds)[number]

const prefixes: Readonly<Record<BookingKind, string>> = {
  stay: 'STAY',
  rent: 'RENT',
  trip: 'TRIP',
  dinner: 'DINE',
  event: 'EVENT',
  other: 'ORDER',
}
// References issued before kinds existed were all Lisbon stays.
const stayPrefixes = ['LIS', 'LISBON']

// The kind travels in the public booking reference, so every guest sees the same picture.
export function newBookingRef(kind: BookingKind, nowMs: number): string {
  return `${prefixes[kind]}-${nowMs.toString(36).toUpperCase()}`
}

export function kindOf(bookingRef: string): BookingKind {
  const prefix = bookingRef.split('-')[0] ?? ''
  if (stayPrefixes.includes(prefix)) return 'stay'
  return bookingKinds.find((kind) => prefixes[kind] === prefix) ?? 'other'
}
