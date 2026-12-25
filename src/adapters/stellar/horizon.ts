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
import { parseUnits, sumUnits } from '../../domain/amount.ts'
import { type AssetRef, isNativeAsset, sameAsset } from '../../domain/asset.ts'
import type { StellarConfig } from './config.ts'
import { toHex } from './hex.ts'
import { toAsset } from './plans.ts'

type AssetRow = Readonly<{
  asset_type?: string | undefined
  asset_code?: string | undefined
  asset_issuer?: string | undefined
}>
type EffectRow = AssetRow & Readonly<{ type: string; account?: string; amount?: string }>
type BalanceRow = AssetRow &
  Readonly<{
    balance: string
    limit?: string
    buying_liabilities?: string
    selling_liabilities?: string
    is_authorized?: boolean
  }>
type PathRow = Readonly<{ source_amount: string; path: readonly unknown[] }>
type AccountRow = Readonly<{
  balances: readonly BalanceRow[]
  subentry_count: number
  num_sponsoring: number
  num_sponsored: number
}>
type HorizonError = Readonly<{
  response?: {
    status?: number
    data?: { extras?: { result_codes?: { transaction?: string } } }
  }
}>

const freshnessWindowSeconds = 120
const baseReserveUnits = 5_000_000n
const includedFailure = 'tx_failed'

export function createServer(config: StellarConfig): Horizon.Server {
  return new Horizon.Server(config.horizonUrl)
}

function assetOf(row: AssetRow, network: AssetRef['network']): AssetRef {
  if (row.asset_type === 'native') return { network, code: 'XLM', issuer: undefined }
  return { network, code: row.asset_code ?? '', issuer: row.asset_issuer }
}

function responseOf(error: unknown): HorizonError['response'] {
  return error instanceof Error ? (error as HorizonError).response : undefined
}

async function readSequence(server: Horizon.Server, channel: string): Promise<string | undefined> {
  try {
    return (await server.loadAccount(channel)).sequenceNumber()
  } catch (error) {
    if (responseOf(error)?.status === 404) return undefined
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
  const code = responseOf(error)?.data?.extras?.result_codes?.transaction
  if (code) return { included: code === includedFailure, detail: code }
  return { included: false, detail: 'unreachable' }
}

export async function submit(signedXdr: string, config: StellarConfig): Promise<SubmitOutcome> {
  const server = createServer(config)
  const transaction = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase)
  try {
    const response = await server.submitTransaction(transaction)
    if (!response.successful) {
      return { kind: 'included_failure', transactionHash: response.hash, detail: includedFailure }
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
      return { kind: 'included_failure', transactionHash, detail: includedFailure }
    }
    return { kind: 'settled', transactionHash, ledgerSequence: record.ledger_attr }
  } catch (error) {
    // Only an explicit 404 proves absence. Any other failure leaves the outcome open.
    if (responseOf(error)?.status === 404) return { kind: 'absent' }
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
    const rows: readonly EffectRow[] = effects.records
    const credits = rows
      .filter((row) => row.type === 'account_credited' && row.account && row.amount)
      .map((row) => ({
        destination: row.account ?? '',
        asset: assetOf(row, config.network),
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

// XLM has a floor the network never lets a payment cross: two base reserves for the account and
// one for each entry it owns or sponsors.
function lockedUnits(account: AccountRow, asset: AssetRef): bigint {
  if (!isNativeAsset(asset)) return 0n
  const { subentry_count, num_sponsoring, num_sponsored } = account
  return BigInt(2 + subentry_count + num_sponsoring - num_sponsored) * baseReserveUnits
}

export function canSpend(account: AccountRow, asset: AssetRef, needUnits: bigint): boolean {
  const row = account.balances.find((entry) => sameAsset(assetOf(entry, asset.network), asset))
  if (!row || row.is_authorized === false) return false
  const offered = balanceUnits(row.selling_liabilities ?? '0')
  return balanceUnits(row.balance) - offered - lockedUnits(account, asset) >= needUnits
}

export function canHold(
  { balances }: Pick<AccountRow, 'balances'>,
  asset: AssetRef,
  units: bigint,
): boolean {
  if (isNativeAsset(asset)) return true
  const row = balances.find((entry) => sameAsset(assetOf(entry, asset.network), asset))
  if (!row || row.is_authorized === false) return false
  if (row.limit === undefined) return true
  const held = balanceUnits(row.balance) + balanceUnits(row.buying_liabilities ?? '0')
  return balanceUnits(row.limit) - held >= units
}

// The signed payment names no intermediate asset, so a cheaper route through one is not a price
// the payer can get.
export function directSourceAmount(rows: readonly PathRow[]): string | undefined {
  return rows
    .filter((row) => row.path.length === 0)
    .map((row) => row.source_amount)
    .sort((left, right) => (parseUnits(left) < parseUnits(right) ? -1 : 1))[0]
}

async function payerReady(
  server: Horizon.Server,
  address: string,
  asset: AssetRef,
  needUnits: bigint,
): Promise<boolean> {
  try {
    const account = await server.loadAccount(address)
    return canSpend(account, asset, needUnits)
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
    const best = directSourceAmount(found.records)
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
    return canHold(await createServer(config).loadAccount(address), asset, 0n)
  } catch {
    return false
  }
}

async function recipientReady(
  server: Horizon.Server,
  address: string,
  asset: AssetRef,
  units: bigint,
): Promise<boolean> {
  try {
    return canHold(await server.loadAccount(address), asset, units)
  } catch {
    return false
  }
}

export async function readReadiness(
  probe: ReadinessProbe,
  config: StellarConfig,
): Promise<Readiness> {
  const server = createServer(config)
  const incoming = sumUnits(probe.legs.map((leg) => leg.targetAmount))
  const { destination, targetAsset } = probe
  const recipientsReady = await recipientReady(server, destination, targetAsset, incoming)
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
