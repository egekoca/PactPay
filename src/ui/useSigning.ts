import { useCallback, useState } from 'react'
import type { PlanVariant } from '../contracts/order.ts'
import type { WalletConnection, WalletSigner } from '../contracts/wallet.ts'
import { api } from './api.ts'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'

export type Signing = Readonly<{
  connection: WalletConnection | undefined
  message: string
  busy: boolean
  connect: () => void
  sign: (variant: PlanVariant, bodyHash: string) => void
}>

async function openWallet(
  orderId: string,
  wallet: WalletSigner,
  phrases: Phrases,
): Promise<Readonly<{ connection: WalletConnection | undefined; message: string }>> {
  const result = await wallet.connect()
  if (!result.ok) {
    const message = result.error.kind === 'missing' ? phrases.noWallet : result.error.message
    return { connection: undefined, message }
  }
  const bound = await api.bindAddress(orderId, result.value.address)
  return bound.ok
    ? { connection: result.value, message: '' }
    : { connection: undefined, message: failureText(bound.error, phrases) }
}

type SignRequest = Readonly<{
  orderId: string
  participantId: string
  variant: PlanVariant
  bodyHash: string
  address: string
  wallet: WalletSigner
  phrases: Phrases
}>

export async function signPlan(request: SignRequest): Promise<string> {
  const body = await api.readPlan(request.orderId, request.variant)
  if (!body.ok) return failureText(body.error, request.phrases)
  if (body.value.variant !== request.variant || body.value.bodyHash !== request.bodyHash)
    return request.phrases.planChanged
  const signed = await request.wallet.sign(body.value.unsignedXdr, {
    address: request.address,
    networkPassphrase: body.value.networkPassphrase,
  })
  if (!signed.ok) {
    return signed.error.kind === 'rejected' ? request.phrases.rejected : signed.error.message
  }
  const sent = await api.approve(
    body.value.bodyHash,
    request.participantId,
    request.variant,
    signed.value.signedXdr,
  )
  return sent.ok ? '' : failureText(sent.error, request.phrases)
}

export function useSigning(
  orderId: string,
  participantId: string,
  wallet: WalletSigner,
  phrases: Phrases,
): Signing {
  const [connection, setConnection] = useState<WalletConnection | undefined>(undefined)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const connect = useCallback(async () => {
    setMessage('')
    const opened = await openWallet(orderId, wallet, phrases)
    setMessage(opened.message)
    if (opened.connection) setConnection(opened.connection)
  }, [orderId, phrases, wallet])

  const runSign = useCallback(
    (variant: PlanVariant, bodyHash: string, address: string) =>
      signPlan({ orderId, participantId, variant, bodyHash, address, wallet, phrases }),
    [orderId, participantId, phrases, wallet],
  )

  const sign = useCallback(
    async (variant: PlanVariant, bodyHash: string) => {
      if (!connection) {
        setMessage(phrases.connectWallet)
        return
      }
      setBusy(true)
      setMessage('')
      try {
        setMessage(await runSign(variant, bodyHash, connection.address))
      } finally {
        setBusy(false)
      }
    },
    [connection, phrases.connectWallet, runSign],
  )

  return {
    connection,
    message,
    busy,
    connect: () => void connect(),
    sign: (variant, bodyHash) => void sign(variant, bodyHash),
  }
}
