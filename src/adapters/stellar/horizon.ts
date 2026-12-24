import { Horizon, TransactionBuilder } from '@stellar/stellar-sdk'
import type {
  CreditFacts,
  LedgerStatus,
  LookupOutcome,
  QuoteProbe,
  QuoteReading,
  Readiness,
  ReadinessProbe,
  SubmitOutcome,
} from '../../application/ports.ts'
import { parseUnits } from '../../domain/amount.ts'
import { type AssetRef, isNativeAsset, sameAsset } from '../../domain/asset.ts'
import type { StellarConfig } from './config.ts'
import { toHex } from './hex.ts'
import { toAsset } from './plans.ts'

type EffectRow = Readonly<{
  type: string
  account?: string
  amount?: string
  asset_type?: string
  asset_code?: string
  asset_issuer?: string
}>
type BalanceRow = Readonly<{
  asset_type: string
  asset_code?: string
  asset_issuer?: string
  balance: string
  is_authorized?: boolean
}>

const freshnessWindowSeconds = 120
const includedFailure = 'tx_failed'

export function createServer(config: StellarConfig): Horizon.Server {
  return new Horizon.Server(config.horizonUrl)
}

function effectAsset(row: EffectRow, network: AssetRef['network']): AssetRef {
  if (row.asset_type === 'native') return { network, code: 'XLM', issuer: undefined }
  return { network, code: row.asset_code ?? '', issuer: row.asset_issuer }
}

function balanceAsset(row: BalanceRow, network: AssetRef['network']): AssetRef {
  if (row.asset_type === 'native') return { network, code: 'XLM', issuer: undefined }
  return { network, code: row.asset_code ?? '', issuer: row.asset_issuer }
}

async function readSequence(server: Horizon.Server, channel: string): Promise<string | undefined> {
  try {
    return (await server.loadAccount(channel)).sequenceNumber()
  } catch (error) {
    if ((error as { response?: { status?: number } }).response?.status === 404) return undefined
    throw error
  }
}

export async function readStatus(channel: string, config: StellarConfig): Promise<LedgerStatus> {
  const server = createServer(config)
  const [ledgers, channelSequence] = await Promise.all([
    server.ledgers().order('desc').limit(1).call(),
    readSequence(server, channel),
  ])
  const latest = ledgers.records[0]
  const closedAt = latest ? Math.floor(new Date(latest.closed_at).getTime() / 1000) : 0
  const nowSeconds = Math.floor(Date.now() / 1000)
  return {
    ledgerTimeSeconds: closedAt,
    // A ledger older than the freshness window cannot support a time bound decision.
    ledgerFresh: closedAt > 0 && nowSeconds - closedAt <= freshnessWindowSeconds,
    channelSequence,
  }
}

function describeFailure(error: unknown): Readonly<{ included: boolean; detail: string }> {
  const extras = (
    error as { response?: { data?: { extras?: { result_codes?: { transaction?: string } } } } }
  ).response?.data?.extras
  const code = extras?.result_codes?.transaction
  if (code) return { included: code === includedFailure, detail: code }
  return { included: false, detail: 'unreachable' }
}

export async function submit(signedXdr: string, config: StellarConfig): Promise<SubmitOutcome> {
  const server = createServer(config)
  const transaction = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase)
  try {
    const response = await server.submitTransaction(transaction)
    if (!response.successful) {
      return { kind: 'included_failure', transactionHash: response.hash, detail: 'tx_failed' }
    }
    return { kind: 'settled', transactionHash: response.hash, ledgerSequence: response.ledger }
  } catch (error) {
    const failure = describeFailure(error)
    if (failure.detail === 'unreachable')
      return { kind: 'unresolved', detail: 'submission unresolved' }
    if (failure.included) {
      return {
        kind: 'included_failure',
        transactionHash: toHex(transaction.hash()),
        detail: failure.detail,
      }
    }
    return { kind: 'rejected', detail: failure.detail }
  }
}

export async function lookup(
  transactionHash: string,
  config: StellarConfig,
): Promise<LookupOutcome> {
  const server = createServer(config)
  try {
    const record = await server.transactions().transaction(transactionHash).call()
    if (record.hash !== transactionHash)
      return { kind: 'unresolved', detail: 'unexpected transaction hash' }
    if (!record.successful) {
      return { kind: 'included_failure', transactionHash, detail: 'tx_failed' }
    }
    return { kind: 'settled', transactionHash, ledgerSequence: record.ledger_attr }
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status
    // Only an explicit 404 proves absence. Any other failure leaves the outcome open.
    if (status === 404) return { kind: 'absent' }
    return { kind: 'unresolved', detail: 'lookup unavailable' }
  }
}

export async function readCredits(
  transactionHash: string,
  config: StellarConfig,
): Promise<CreditFacts | undefined> {
  const server = createServer(config)
  try {
    const record = await server.transactions().transaction(transactionHash).call()
    if (record.hash !== transactionHash) return undefined
    const effects = await server.effects().forTransaction(transactionHash).limit(200).call()
    const credits = (effects.records as unknown as EffectRow[])
      .filter((row) => row.type === 'account_credited' && row.account && row.amount)
      .map((row) => ({
        destination: row.account ?? '',
        asset: effectAsset(row, config.network),
        amount: row.amount ?? '0',
      }))
    return { succeeded: record.successful, ledgerSequence: record.ledger_attr, credits }
  } catch {
    return undefined
  }
}

function balanceUnits(balance: string): bigint {
  try {
    return parseUnits(balance)
  } catch {
    // parseUnits rejects zero because no payment leg may be zero; a zero balance is still valid.
    return 0n
  }
}

function hasHeadroom(rows: readonly BalanceRow[], asset: AssetRef, needUnits: bigint): boolean {
  const row = rows.find((entry) => sameAsset(balanceAsset(entry, asset.network), asset))
  if (!row) return false
  if (row.is_authorized === false) return false
  return balanceUnits(row.balance) >= needUnits
}

async function payerReady(
  server: Horizon.Server,
  address: string,
  asset: AssetRef,
  needUnits: bigint,
): Promise<boolean> {
  try {
    const account = await server.loadAccount(address)
    return hasHeadroom(account.balances as unknown as BalanceRow[], asset, needUnits)
  } catch {
    return false
  }
}

// Horizon's strict receive path search is the independent reference. It answers how much of the
// source asset the network currently needs to deliver the exact target amount.
export async function readQuote(probe: QuoteProbe, config: StellarConfig): Promise<QuoteReading> {
  const server = createServer(config)
  try {
    const found = await server
      .strictReceivePaths(
        [toAsset(probe.sourceAsset)],
        toAsset(probe.targetAsset),
        probe.targetAmount,
      )
      .call()
    const best = (found.records as unknown as readonly Readonly<{ source_amount: string }>[])
      .map((row) => row.source_amount)
      .sort((left, right) => (parseUnits(left) < parseUnits(right) ? -1 : 1))[0]
    if (!best) return { kind: 'unavailable', detail: 'no route' }
    return { kind: 'quoted', sourceAmount: best }
  } catch {
    return { kind: 'unavailable', detail: 'path search failed' }
  }
}

// A refund cannot reach an account that never opened a trustline for the asset, which is the
// normal case for someone who paid by conversion from another asset.
export async function canReceive(
  address: string,
  asset: AssetRef,
  config: StellarConfig,
): Promise<boolean> {
  if (isNativeAsset(asset)) return true
  try {
    const account = await createServer(config).loadAccount(address)
    const rows = account.balances as unknown as BalanceRow[]
    return rows.some(
      (row) => sameAsset(balanceAsset(row, asset.network), asset) && row.is_authorized !== false,
    )
  } catch {
    return false
  }
}

export async function readReadiness(
  probe: ReadinessProbe,
  config: StellarConfig,
): Promise<Readiness> {
  const server = createServer(config)
  let recipientsReady = false
  try {
    const merchant = await server.loadAccount(probe.destination)
    const rows = merchant.balances as unknown as BalanceRow[]
    recipientsReady =
      isNativeAsset(probe.targetAsset) ||
      rows.some((row) => sameAsset(balanceAsset(row, probe.targetAsset.network), probe.targetAsset))
  } catch {
    recipientsReady = false
  }
  const checks = await Promise.all(
    probe.legs.map(async (leg) => {
      const address = probe.addresses[leg.payerId]
      if (!address) return false
      const need = parseUnits(leg.sourceMaxAmount ?? leg.targetAmount)
      return payerReady(server, address, leg.sourceAsset, need)
    }),
  )
  return { spendable: checks.every(Boolean), recipientsReady }
}
