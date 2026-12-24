import { useState } from 'react'
import type { FundTestAccount } from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import { api } from './api.ts'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'
import { type OrderDraft, toOrder } from './orderDraft.ts'
import { refundOrder } from './refundOrder.ts'

export type Invite = Readonly<{ participantId: string; code: string }>
export type MerchantAction =
  'attempt' | 'releaseA' | { inventoryConfirmedFor: string } | 'reconcile'
export type RefundWith = (order: OrderView, wallet: WalletSigner) => void

function runAction(orderId: string, action: MerchantAction) {
  if (action === 'attempt') return api.openAttempt(orderId)
  if (action === 'reconcile') return api.reconcile(orderId)
  return action === 'releaseA'
    ? api.release(orderId, { variant: 'A' })
    : api.release(orderId, { variant: 'B', ...action })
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

// Only the id survives a reload of this tab. Access still comes from the session cookie.
const openOrderKey = 'pactpay.merchant.order'

export function useMerchantOrder(
  fundTestAccount: FundTestAccount,
  phrases: Phrases,
): MerchantOrder {
  const [orderId, setOrderId] = useState(() => sessionStorage.getItem(openOrderKey) ?? undefined)
  const [invites, setInvites] = useState<readonly Invite[]>([])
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
    const order = toOrder(draft, `LIS-${Date.now().toString(36).toUpperCase()}`)
    if (!order) return phrases.checkFields
    const session = key ? await api.merchantSession(key) : await api.openTestSession()
    if (!session.ok) return failureText(session.error, phrases)
    const created = await api.createOrder(order)
    if (!created.ok) return failureText(created.error, phrases)
    const { orderId: createdId, channel } = created.value
    sessionStorage.setItem(openOrderKey, createdId)
    setOrderId(createdId)
    setInvites(created.value.invites)
    return channel && !(await fundTestAccount(channel)) ? phrases.channelUnfunded : ''
  }
  const act = async (action: MerchantAction) => {
    if (!orderId) return ''
    const result = await runAction(orderId, action)
    return result.ok ? '' : failureText(result.error, phrases)
  }

  return {
    orderId,
    invites,
    message,
    busy,
    create: (key, draft) => void run(() => create(key, draft)),
    act: (action) => void run(() => act(action)),
    refund: (order, wallet) => void run(() => refundOrder({ api, wallet, order, phrases })),
  }
}
