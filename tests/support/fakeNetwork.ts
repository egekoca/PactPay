import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from '@stellar/stellar-sdk'
import { orderChannel } from '../../src/adapters/stellar/channels.ts'
import type { StellarConfig } from '../../src/adapters/stellar/config.ts'
import { buildPlans } from '../../src/adapters/stellar/plans.ts'
import {
  assemble,
  bodyHashOf,
  verifyApproval,
  verifyRefund,
} from '../../src/adapters/stellar/signatures.ts'
import type {
  CreditFacts,
  LedgerPort,
  LedgerStatus,
  LookupOutcome,
  QuoteProbe,
  QuoteReading,
  Readiness,
  SubmitOutcome,
} from '../../src/application/ports.ts'
import type { AssetRef } from '../../src/domain/asset.ts'

export type FakeNetwork = Readonly<{
  config: StellarConfig
  ledger: LedgerPort
  channel: Keypair
  advanceTo: (seconds: number) => void
  nowSeconds: () => number
  setFresh: (fresh: boolean) => void
  setReadiness: (readiness: Readiness) => void
  setQuote: (reading: QuoteReading) => void
  setCanReceive: (open: boolean) => void
  dropSubmissions: (drop: boolean) => void
  submissions: () => number
}>

type Included = Readonly<{
  succeeded: boolean
  ledgerSequence: number
  credits: readonly Readonly<{ destination: string; asset: AssetRef; amount: string }>[]
}>

type FullTransaction = Exclude<
  ReturnType<typeof TransactionBuilder.fromXDR>,
  { innerTransaction: unknown }
>

type AnyOperation = FullTransaction['operations'][number]

function assetOf(asset: Asset, network: AssetRef['network']) {
  return {
    network,
    code: asset.isNative() ? 'XLM' : asset.getCode(),
    issuer: asset.isNative() ? undefined : asset.getIssuer(),
  }
}

function creditOf(operation: AnyOperation, network: AssetRef['network']) {
  if (operation.type === 'payment') {
    return [
      {
        destination: operation.destination,
        asset: assetOf(operation.asset, network),
        amount: operation.amount,
      },
    ]
  }
  if (operation.type === 'pathPaymentStrictReceive') {
    return [
      {
        destination: operation.destination,
        asset: assetOf(operation.destAsset, network),
        amount: operation.destAmount,
      },
    ]
  }
  return []
}

function creditsOf(
  transaction: ReturnType<typeof TransactionBuilder.fromXDR>,
  network: AssetRef['network'],
) {
  if ('innerTransaction' in transaction) return []
  return transaction.operations.flatMap((operation) => creditOf(operation, network))
}

function signedByAll(transaction: ReturnType<typeof TransactionBuilder.fromXDR>): boolean {
  if ('innerTransaction' in transaction) return false
  const message = Buffer.from(transaction.hash())
  const required = new Set([
    transaction.source,
    ...transaction.operations.map((operation) => operation.source ?? transaction.source),
  ])
  return [...required].every((address) =>
    transaction.signatures.some((entry) => {
      const raw = (entry.signature as { value?: unknown }).value
      if (!(raw instanceof Uint8Array)) return false
      return Keypair.fromPublicKey(address).verify(message, Buffer.from(raw))
    }),
  )
}

export function createFakeNetwork(startSeconds = 1_700_000_000): FakeNetwork {
  const channel = Keypair.random()
  const config: StellarConfig = {
    network: 'TESTNET',
    networkPassphrase: Networks.TESTNET,
    horizonUrl: 'memory',
    baseFeeStroops: '100000',
    channelAddress: channel.publicKey(),
    channelSecret: channel.secret(),
  }
  let clock = startSeconds
  let fresh = true
  let dropped = false
  let sequence = 100n
  let ledgerSequence = 5_000
  let submissions = 0
  let readiness: Readiness = { spendable: true, recipientsReady: true }
  let quoting: QuoteReading = { kind: 'quoted', sourceAmount: '100' }
  let receiving = true
  const included = new Map<string, Included>()

  const refusal = (transaction: FullTransaction): string | undefined => {
    if (dropped) return 'unresolved'
    if (BigInt(transaction.sequence) !== sequence + 1n) return 'tx_bad_seq'
    const bounds = transaction.timeBounds
    if (bounds && clock > Number(bounds.maxTime)) return 'tx_too_late'
    if (bounds && clock < Number(bounds.minTime)) return 'tx_too_early'
    return undefined
  }

  const submit = async (signedXdr: string): Promise<SubmitOutcome> => {
    submissions += 1
    const transaction = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase)
    if ('innerTransaction' in transaction) return { kind: 'rejected', detail: 'fee_bump' }
    const hash = Buffer.from(transaction.hash()).toString('hex')
    const refused = refusal(transaction)
    if (refused === 'unresolved') return { kind: 'unresolved', detail: 'connection lost' }
    if (refused) return { kind: 'rejected', detail: refused }
    sequence += 1n
    ledgerSequence += 1
    if (!signedByAll(transaction)) {
      included.set(hash, { succeeded: false, ledgerSequence, credits: [] })
      return { kind: 'included_failure', transactionHash: hash, detail: 'tx_failed' }
    }
    included.set(hash, {
      succeeded: true,
      ledgerSequence,
      credits: creditsOf(transaction, config.network),
    })
    return { kind: 'settled', transactionHash: hash, ledgerSequence }
  }

  const ledger: LedgerPort = {
    network: config.network,
    networkPassphrase: config.networkPassphrase,
    channelAddress: config.channelAddress,
    orderChannel: (orderId) => orderChannel(orderId, config),
    validAddress: (address) => StrKey.isValidEd25519PublicKey(address),
    status: async (): Promise<LedgerStatus> => ({
      ledgerTimeSeconds: clock,
      ledgerFresh: fresh,
      channelSequence: sequence.toString(),
    }),
    buildPlans: async (request) => buildPlans(request, config),
    verifyApproval: async (probe) => verifyApproval(probe, config),
    assemble: async (unsignedXdr, signatures, orderId) =>
      assemble(unsignedXdr, signatures, orderId, config),
    bodyHash: async (unsignedXdr) => bodyHashOf(unsignedXdr, config),
    submit,
    lookup: async (transactionHash): Promise<LookupOutcome> => {
      if (dropped) return { kind: 'unresolved', detail: 'lookup unavailable' }
      const found = included.get(transactionHash)
      if (!found) return { kind: 'absent' }
      if (!found.succeeded) {
        return { kind: 'included_failure', transactionHash, detail: 'tx_failed' }
      }
      return { kind: 'settled', transactionHash, ledgerSequence: found.ledgerSequence }
    },
    credits: async (transactionHash): Promise<CreditFacts | undefined> => {
      if (dropped) return undefined
      return included.get(transactionHash)
    },
    readiness: async () => readiness,
    quote: async (_probe: QuoteProbe) => quoting,
    canReceive: async () => receiving,
    verifyRefund: async (signedXdr, merchant) => verifyRefund(signedXdr, merchant, config),
    buildRefund: async (request) => {
      const builder = new TransactionBuilder(new Account(request.merchant, sequence.toString()), {
        networkPassphrase: config.networkPassphrase,
        fee: config.baseFeeStroops,
        timebounds: { minTime: '0', maxTime: String(request.validSeconds) },
      })
      for (const payout of request.payouts) {
        builder.addOperation(
          Operation.payment({
            source: request.merchant,
            destination: payout.destination,
            asset: new Asset(request.asset.code, request.asset.issuer ?? ''),
            amount: payout.amount,
          }),
        )
      }
      const transaction = builder.build()
      return {
        bodyHash: Buffer.from(transaction.hash()).toString('hex'),
        unsignedXdr: transaction.toXDR(),
      }
    },
  }

  return {
    config,
    ledger,
    channel,
    advanceTo: (seconds) => {
      clock = seconds
    },
    nowSeconds: () => clock,
    setFresh: (value) => {
      fresh = value
    },
    setReadiness: (value) => {
      readiness = value
    },
    setQuote: (value) => {
      quoting = value
    },
    setCanReceive: (value) => {
      receiving = value
    },
    dropSubmissions: (value) => {
      dropped = value
    },
    submissions: () => submissions,
  }
}
