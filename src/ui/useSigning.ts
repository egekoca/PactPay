import { useCallback, useState } from 'react'
import type { WalletConnection, WalletSigner } from '../contracts/wallet.ts'
import { api } from './api.ts'
import type { Phrases } from './copy.ts'

export type Signing = Readonly<{
  connection: WalletConnection | undefined
  message: string
  busy: boolean
  connect: () => void
  sign: (variant: 'A' | 'B') => void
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
  return { connection: result.value, message: bound.ok ? '' : bound.error.detail }
}

type SignRequest = Readonly<{
  orderId: string
  participantId: string
  variant: 'A' | 'B'
  address: string
  wallet: WalletSigner
  phrases: Phrases
}>

async function signPlan(request: SignRequest): Promise<string> {
  const body = await api.readPlan(request.orderId, request.variant)
  if (!body.ok) return body.error.detail
  // The passphrase and the body both come from the server, so the wallet signs what was frozen.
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
  return sent.ok ? '' : sent.error.detail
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
    (variant: 'A' | 'B', address: string) =>
      signPlan({ orderId, participantId, variant, address, wallet, phrases }),
    [orderId, participantId, phrases, wallet],
  )

  const sign = useCallback(
    async (variant: 'A' | 'B') => {
      if (!connection) {
        setMessage(phrases.connectWallet)
        return
      }
      setBusy(true)
      setMessage('')
      try {
        setMessage(await runSign(variant, connection.address))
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
    sign: (variant) => void sign(variant),
  }
}
