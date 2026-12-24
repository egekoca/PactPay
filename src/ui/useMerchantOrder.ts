import { useState } from 'react'
import type { FundTestAccount } from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import { api } from './api.ts'
import type { OrderDraft } from './components/OrderForm.tsx'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'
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

export function sampleOrder(draft: Omit<OrderDraft, 'key'>, bookingRef: string) {
  const asset = { network: 'TESTNET' as const, code: draft.assetCode, issuer: draft.issuer }
  const direct = (payerId: string, targetAmount: string) => ({
    payerId,
    sourceAsset: asset,
    targetAmount,
  })
  return {
    bookingRef,
    destination: draft.destination,
    targetAsset: asset,
    targetTotalAmount: '300',
    participants: [
      { id: 'ege', displayName: 'Ege' },
      { id: 'emir', displayName: 'Emir' },
      { id: 'deniz', displayName: 'Deniz' },
    ],
    plans: [
      { variant: 'A', legs: [direct('ege', '100'), direct('emir', '100'), direct('deniz', '100')] },
      { variant: 'B', legs: [direct('ege', '150'), direct('emir', '150')] },
    ],
    primaryHoldSeconds: 600,
    backupHoldSeconds: 600,
  }
}

export type MerchantOrder = Readonly<{
  orderId: string | undefined
  invites: readonly Invite[]
  message: string
  busy: boolean
  create: (draft: OrderDraft) => void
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
  const create = async (draft: OrderDraft) => {
    const session = draft.key ? await api.merchantSession(draft.key) : await api.openTestSession()
    if (!session.ok) return failureText(session.error, phrases)
    const created = await api.createOrder(
      sampleOrder(draft, `LIS-${Date.now().toString(36).toUpperCase()}`),
    )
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
    create: (draft) => void run(() => create(draft)),
    act: (action) => void run(() => act(action)),
    refund: (order, wallet) => void run(() => refundOrder({ api, wallet, order, phrases })),
  }
}
