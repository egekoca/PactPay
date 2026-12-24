import { createHmac } from 'node:crypto'
import { Keypair } from '@stellar/stellar-sdk'
import type { StellarConfig } from './config.ts'

// One abandoned booking must not block another visitor, so an open Testnet order owns a channel
// derived from the server secret and its order id. Only the public address ever leaves the server.
function derivedChannel(orderId: string, config: StellarConfig): Keypair {
  const seed = createHmac('sha256', config.channelSecret)
    .update(`pactpay-order-channel:${orderId}`)
    .digest()
  return Keypair.fromRawEd25519Seed(seed)
}

export function orderChannel(orderId: string, config: StellarConfig): string {
  return derivedChannel(orderId, config).publicKey()
}

export function channelSigner(source: string, orderId: string, config: StellarConfig): Keypair {
  const candidate =
    source === config.channelAddress
      ? Keypair.fromSecret(config.channelSecret)
      : derivedChannel(orderId, config)
  if (candidate.publicKey() !== source) throw new Error('UNKNOWN_CHANNEL')
  return candidate
}
