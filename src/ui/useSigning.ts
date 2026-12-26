import { useCallback, useState } from 'react'
import type { PlanVariant } from '../contracts/order.ts'
import type { WalletConnection, WalletSigner } from '../contracts/wallet.ts'
import type { Api } from './api.ts'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'
import { walletText } from './walletText.ts'

export type SigningScope = Readonly<{
  api: Api
  orderId: string
  participantId: string
  wallet: WalletSigner
  phrases: Phrases
}>
export type Signing = Readonly<{
  connection: WalletConnection | undefined
  message: string
  busy: boolean
  // What the wallet window is asking for right now. The page itself does not change meanwhile.
  pending: 'connect' | PlanVariant | undefined
  connect: () => void
  sign: (variant: PlanVariant, bodyHash: string) => void
}>

async function openWallet({
  api,
  orderId,
  wallet,
  phrases,
}: SigningScope): Promise<Readonly<{ connection: WalletConnection | undefined; message: string }>> {
  const result = await wallet.connect()
  if (!result.ok) return { connection: undefined, message: walletText(result.error, phrases) }
  const bound = await api.bindAddress(orderId, result.value.address)
  return bound.ok
    ? { connection: result.value, message: '' }
    : { connection: undefined, message: failureText(bound.error, phrases) }
}

type SignRequest = SigningScope &
  Readonly<{
    variant: PlanVariant
    bodyHash: string
    address: string
  }>

export async function signPlan(request: SignRequest): Promise<string> {
  const body = await request.api.readPlan(request.orderId, request.variant)
  if (!body.ok) return failureText(body.error, request.phrases)
  if (body.value.variant !== request.variant || body.value.bodyHash !== request.bodyHash)
    return request.phrases.planChanged
  const signed = await request.wallet.sign(body.value.unsignedXdr, {
    address: request.address,
    networkPassphrase: body.value.networkPassphrase,
  })
  if (!signed.ok) return walletText(signed.error, request.phrases)
  const sent = await request.api.approve(
    body.value.bodyHash,
    request.participantId,
    request.variant,
    signed.value.signedXdr,
  )
  return sent.ok ? '' : failureText(sent.error, request.phrases)
}

export function useSigning(scope: SigningScope): Signing {
  const { api, orderId, participantId, wallet, phrases } = scope
  const [connection, setConnection] = useState<WalletConnection | undefined>(undefined)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Signing['pending']>()

  const connect = useCallback(async () => {
    setMessage('')
    setPending('connect')
    try {
      const opened = await openWallet({ api, orderId, participantId, wallet, phrases })
      setMessage(opened.message)
      if (opened.connection) setConnection(opened.connection)
    } finally {
      setPending(undefined)
    }
  }, [api, orderId, participantId, phrases, wallet])

  const runSign = useCallback(
    (variant: PlanVariant, bodyHash: string, address: string) =>
      signPlan({ api, orderId, participantId, variant, bodyHash, address, wallet, phrases }),
    [api, orderId, participantId, phrases, wallet],
  )

  const sign = useCallback(
    async (variant: PlanVariant, bodyHash: string) => {
      if (!connection) {
        setMessage(phrases.connectWallet)
        return
      }
      setBusy(true)
      setPending(variant)
      setMessage('')
      try {
        setMessage(await runSign(variant, bodyHash, connection.address))
      } finally {
        setPending(undefined)
        setBusy(false)
      }
    },
    [connection, phrases.connectWallet, runSign],
  )

  return {
    connection,
    message,
    busy,
    pending,
    connect: () => void connect(),
    sign: (variant, bodyHash) => void sign(variant, bodyHash),
  }
}
