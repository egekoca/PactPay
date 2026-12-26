import { decimalAmountSchema } from '../contracts/asset.ts'
import { type CreateOrderInput, createOrderSchema } from '../contracts/order.ts'
import type { BookingKind } from './bookingKind.ts'

export type DraftGuest = Readonly<{ id: string; name: string }>
export type OrderDraft = Readonly<{
  kind: BookingKind
  destination: string
  issuer: string
  assetCode: string
  total: string
  guests: readonly DraftGuest[]
  // The guest whose share the others take over in plan B. Without one there is only plan A.
  leaverId: string
  mainWindowSeconds: number
}>

export const maxGuests = 8
export const nativeCode = 'XLM'
const decimals = 7
const backupWindowSeconds = 900

export const defaultDraft: OrderDraft = {
  kind: 'stay',
  destination: '',
  issuer: '',
  assetCode: nativeCode,
  total: '300',
  guests: [
    { id: 'guest-1', name: 'Ege' },
    { id: 'guest-2', name: 'Emir' },
    { id: 'guest-3', name: 'Deniz' },
  ],
  leaverId: 'guest-3',
  mainWindowSeconds: 600,
}

// Shares are cut in the smallest unit, and the first guests carry what does not divide evenly.
export function splitEvenly(total: string, count: number): readonly string[] {
  if (count < 1 || !decimalAmountSchema.safeParse(total).success) return []
  const [whole = '0', fraction = ''] = total.split('.')
  const units = BigInt(whole + fraction.padEnd(decimals, '0'))
  const share = units / BigInt(count)
  const extra = Number(units % BigInt(count))
  return Array.from({ length: count }, (_, index) => {
    const digits = (index < extra ? share + 1n : share).toString().padStart(decimals + 1, '0')
    const cents = digits.slice(-decimals).replace(/0+$/, '')
    return digits.slice(0, -decimals) + (cents ? `.${cents}` : '')
  })
}

export function addGuest(draft: OrderDraft): OrderDraft {
  const numbers = draft.guests.map((guest) => Number(guest.id.split('-')[1]))
  const id = `guest-${Math.max(0, ...numbers) + 1}`
  return { ...draft, guests: [...draft.guests, { id, name: '' }] }
}

export function removeGuest(draft: OrderDraft, id: string): OrderDraft {
  const guests = draft.guests.filter((guest) => guest.id !== id)
  return { ...draft, guests, leaverId: draft.leaverId === id ? '' : draft.leaverId }
}

// Undefined when a field would be refused by the server's own order schema.
export function toOrder(draft: OrderDraft, bookingRef: string): CreateOrderInput | undefined {
  const asset = {
    network: 'TESTNET' as const,
    code: draft.assetCode,
    ...(draft.assetCode === nativeCode ? {} : { issuer: draft.issuer }),
  }
  const plan = (variant: 'A' | 'B', payers: readonly DraftGuest[]) => {
    const shares = splitEvenly(draft.total, payers.length)
    return {
      variant,
      legs: payers.map(({ id }, index) => ({
        payerId: id,
        sourceAsset: asset,
        targetAmount: shares[index],
      })),
    }
  }
  const staying = draft.guests.filter((guest) => guest.id !== draft.leaverId)
  const parsed = createOrderSchema.safeParse({
    bookingRef,
    destination: draft.destination,
    targetAsset: asset,
    targetTotalAmount: draft.total,
    participants: draft.guests.map(({ id, name }) => ({ id, displayName: name.trim() })),
    plans: [plan('A', draft.guests), ...(draft.leaverId ? [plan('B', staying)] : [])],
    primaryHoldSeconds: draft.mainWindowSeconds,
    backupHoldSeconds: backupWindowSeconds,
  })
  return parsed.data
}
