import { Networks } from '@stellar/stellar-sdk'
import type { StellarNetwork } from '../../domain/asset.ts'

export type StellarConfig = Readonly<{
  network: StellarNetwork
  networkPassphrase: string
  horizonUrl: string
  baseFeeStroops: string
  channelAddress: string
  channelSecret: string
}>

const horizonByNetwork: Readonly<Partial<Record<StellarNetwork, string>>> = {
  TESTNET: 'https://horizon-testnet.stellar.org',
  PUBLIC: 'https://horizon.stellar.org',
}
const explorerByNetwork: Readonly<Partial<Record<StellarNetwork, string>>> = {
  TESTNET: 'https://stellar.expert/explorer/testnet/tx',
  PUBLIC: 'https://stellar.expert/explorer/public/tx',
}

export function passphraseFor(network: StellarNetwork, fallback: string): string {
  if (network === 'TESTNET') return Networks.TESTNET
  if (network === 'PUBLIC') return Networks.PUBLIC
  return fallback
}

export function explorerUrl(config: StellarConfig, transactionHash: string): string | undefined {
  const base = explorerByNetwork[config.network]
  return base ? `${base}/${transactionHash}` : undefined
}

export function horizonUrlFor(network: StellarNetwork): string | undefined {
  return horizonByNetwork[network]
}
