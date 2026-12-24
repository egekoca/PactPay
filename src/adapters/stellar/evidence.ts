import { z } from 'zod'
import { accountIdSchema, decimalAmountSchema } from '../../contracts/asset.ts'
import type { EvidenceResult, TestnetRecord } from '../../contracts/evidence.ts'

const transactionSchema = z.object({
  hash: z.string(),
  ledger: z.number().int(),
  successful: z.boolean(),
  source_account: accountIdSchema,
  operation_count: z.number().int(),
})
const operationsSchema = z.object({ _embedded: z.object({ records: z.array(z.unknown()) }) })
const paymentSchema = z.object({
  type: z.literal('payment'),
  transaction_successful: z.literal(true),
  transaction_hash: z.string(),
  from: accountIdSchema,
  to: accountIdSchema,
  asset_code: z.string(),
  asset_issuer: accountIdSchema,
  amount: decimalAmountSchema,
})

function matchPayments(record: TestnetRecord, operations: unknown[]): boolean {
  if (operations.length !== record.payers) return false
  const payers = new Set<string>()
  for (const operation of operations) {
    const payment = paymentSchema.safeParse(operation)
    if (!payment.success) return false
    const leg = payment.data
    if (
      leg.transaction_hash !== record.hash ||
      leg.to !== record.recipient ||
      leg.asset_code !== 'PPUSD' ||
      leg.asset_issuer !== record.issuer ||
      leg.amount !== `${record.share}.0000000` ||
      leg.from === leg.to
    )
      return false
    payers.add(leg.from)
  }
  return payers.size === record.payers
}

export async function checkEvidence(
  record: TestnetRecord,
  read: typeof fetch = fetch,
): Promise<EvidenceResult> {
  const url = `https://horizon-testnet.stellar.org/transactions/${record.hash}`
  const options = {
    signal: AbortSignal.timeout(12000),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  } as const
  try {
    const [transaction, operations] = await Promise.all([
      read(url, options),
      read(`${url}/operations`, options),
    ])
    if (!transaction.ok || !operations.ok) return 'unavailable'
    const parsed = transactionSchema.safeParse(await transaction.json())
    const page = operationsSchema.safeParse(await operations.json())
    if (!parsed.success || !page.success) return 'unavailable'
    const tx = parsed.data
    return tx.successful &&
      tx.hash === record.hash &&
      tx.ledger === record.ledger &&
      tx.source_account === record.channel &&
      tx.operation_count === record.payers &&
      matchPayments(record, page.data._embedded.records)
      ? 'matched'
      : 'mismatch'
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException)
      return 'unavailable'
    throw error
  }
}
