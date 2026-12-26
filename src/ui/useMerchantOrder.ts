import { useState } from 'react'
import { createdOrderSchema } from '../contracts/order.ts'
import type { FundTestAccount } from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import { createApi, parseJson } from './api.ts'
import { newBookingRef } from './bookingKind.ts'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'
import { type OrderDraft, toOrder } from './orderDraft.ts'
import { refundOrder } from './refundOrder.ts'

export type Invite = Readonly<{ participantId: string; code: string }>
export type MerchantAction =
  'attempt' | 'releaseA' | { inventoryConfirmedFor: string } | 'reconcile'
export type RefundWith = (order: OrderView, wallet: WalletSigner) => void

// Its own seat keeps the merchant signed in when a guest link opens in the same browser.
export const merchantApi = createApi('console')

function runAction(orderId: string, action: MerchantAction) {
  if (action === 'attempt') return merchantApi.openAttempt(orderId)
  if (action === 'reconcile') return merchantApi.reconcile(orderId)
  return action === 'releaseA'
    ? merchantApi.release(orderId, { variant: 'A' })
    : merchantApi.release(orderId, { variant: 'B', ...action })
}

export type MerchantOrder = Readonly<{
  orderId: string | undefined
  invites: readonly Invite[]
  message: string
  busy: boolean
  create: (key: string, draft: OrderDraft) => void
  act: (action: MerchantAction) => void
  refund: RefundWith
}>

// The open order and its unused invites survive a reload of this tab and nothing else. Access still
// comes from the session cookie.
const openOrderKey = 'pactpay.merchant.order'

function readOpenOrder() {
  return createdOrderSchema.safeParse(parseJson(sessionStorage.getItem(openOrderKey) ?? '')).data
}

export function useMerchantOrder(
  fundTestAccount: FundTestAccount,
  phrases: Phrases,
): MerchantOrder {
  const [opened, setOpened] = useState(readOpenOrder)
  const orderId = opened?.orderId
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<string>) => {
    setBusy(true)
    setMessage('')
    try {
      setMessage(await work())
    } finally {
      setBusy(false)
    }
  }
  const create = async (key: string, draft: OrderDraft) => {
    const order = toOrder(draft, newBookingRef(draft.kind, Date.now()))
    if (!order) return phrases.checkFields
    const session = key
      ? await merchantApi.merchantSession(key)
      : await merchantApi.openTestSession()
    if (!session.ok) return failureText(session.error, phrases)
    const created = await merchantApi.createOrder(order)
    if (!created.ok) return failureText(created.error, phrases)
    const { channel } = created.value
    sessionStorage.setItem(openOrderKey, JSON.stringify(created.value))
    setOpened(created.value)
    return channel && !(await fundTestAccount(channel)) ? phrases.channelUnfunded : ''
  }
  const act = async (action: MerchantAction) => {
    if (!orderId) return ''
    const result = await runAction(orderId, action)
    return result.ok ? '' : failureText(result.error, phrases)
  }

  return {
    orderId,
    invites: opened?.invites ?? [],
    message,
    busy,
    create: (key, draft) => void run(() => create(key, draft)),
    act: (action) => void run(() => act(action)),
    refund: (order, wallet) =>
      void run(() => refundOrder({ api: merchantApi, wallet, order, phrases })),
  }
}
