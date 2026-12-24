import { useCallback, useState } from 'react'
import type { FundTestAccount } from '../contracts/trial.ts'
import { api } from './api.ts'
import type { OrderDraft } from './components/OrderForm.tsx'

export type Invite = Readonly<{ participantId: string; code: string }>
export type MerchantAction =
  'attempt' | 'releaseA' | { inventoryConfirmedFor: string } | 'reconcile'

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
  create: (draft: OrderDraft) => void
  act: (action: MerchantAction) => void
}>

export function useMerchantOrder(
  fundTestAccount: FundTestAccount,
  channelUnfunded: string,
): MerchantOrder {
  const [orderId, setOrderId] = useState<string | undefined>(undefined)
  const [invites, setInvites] = useState<readonly Invite[]>([])
  const [message, setMessage] = useState('')

  const create = useCallback(
    async (draft: OrderDraft) => {
      setMessage('')
      const session = draft.key ? await api.merchantSession(draft.key) : await api.openTestSession()
      if (!session.ok) {
        setMessage(session.error.detail)
        return
      }
      const created = await api.createOrder(
        sampleOrder(draft, `LIS-${Date.now().toString(36).toUpperCase()}`),
      )
      if (!created.ok) {
        setMessage(created.error.detail)
        return
      }
      setOrderId(created.value.orderId)
      setInvites(created.value.invites)
      const { channel } = created.value
      if (channel && !(await fundTestAccount(channel))) setMessage(channelUnfunded)
    },
    [channelUnfunded, fundTestAccount],
  )

  const act = useCallback(
    async (action: MerchantAction) => {
      if (!orderId) return
      setMessage('')
      const result = await runAction(orderId, action)
      if (!result.ok) setMessage(`${result.error.code}: ${result.error.detail}`)
    },
    [orderId],
  )

  return {
    orderId,
    invites,
    message,
    create: (draft) => void create(draft),
    act: (action) => void act(action),
  }
}
