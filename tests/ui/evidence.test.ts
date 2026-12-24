import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkEvidence } from '../../src/adapters/stellar/evidence.ts'
import { records } from '../../src/ui/records.ts'

const archive = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../docs/${name}.json`, import.meta.url), 'utf8'))

test('Public Testnet details match the two separate archived runs and README', () => {
  const main = archive('live-demo-evidence')
  const backup = archive('testnet-evidence')
  const scenario = backup.scenarios[1]
  assert.equal(records.A.hash, main.receipt.transactionHash)
  assert.equal(records.A.ledger, main.receipt.ledgerSequence)
  assert.equal(records.A.recipient, main.merchant)
  assert.equal(records.A.issuer, main.asset.issuer)
  assert.equal(records.A.channel, main.channel)
  assert.equal(main.secondReleaseBody.detail, 'stop:paid')
  assert.equal(records.B.hash, scenario.planBBodyHash)
  assert.equal(records.B.hash, scenario.settledHash)
  assert.equal(records.B.ledger, scenario.settledLedger)
  assert.equal(records.B.recipient, backup.accounts.merchant)
  assert.equal(records.B.issuer, backup.asset.issuer)
  assert.equal(records.B.channel, backup.accounts.channel)
  assert.equal(scenario.expiredAttempt, 'tx_too_late')
  assert.equal(scenario.thirdPayerBefore, scenario.thirdPayerAfter)
  assert.notEqual(records.A.hash, records.B.hash)
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  for (const record of Object.values(records)) {
    assert.ok(readme.includes(record.hash))
    assert.ok(readme.includes(String(record.ledger)))
    assert.equal(BigInt(record.share) * BigInt(record.payers), 300n)
  }
})

const record = records.B
const transaction = {
  successful: true,
  hash: record.hash,
  ledger: record.ledger,
  source_account: record.channel,
  operation_count: 2,
}
const payment = {
  type: 'payment',
  transaction_successful: true,
  transaction_hash: record.hash,
  from: records.A.recipient,
  to: record.recipient,
  asset_code: 'PPUSD',
  asset_issuer: record.issuer,
  amount: '150.0000000',
}
const second = { ...payment, from: records.A.issuer }
function lookup(tx: unknown, operations: unknown[]) {
  return checkEvidence(record, async (url) =>
    Response.json(
      String(url).endsWith('/operations') ? { _embedded: { records: operations } } : tx,
    ),
  )
}

test('A fresh match requires the correct transaction and every distinct direct payment', async () => {
  assert.equal(await lookup(transaction, [payment, second]), 'matched')
  for (const change of [
    { successful: false },
    { hash: records.A.hash },
    { ledger: 1 },
    { operation_count: 3 },
    { source_account: records.A.channel },
  ]) {
    assert.equal(await lookup({ ...transaction, ...change }, [payment, second]), 'mismatch')
  }
  for (const change of [
    { asset_issuer: records.A.issuer },
    { asset_code: 'USD' },
    { to: records.A.recipient },
    { amount: '149.9999999' },
    { transaction_hash: records.A.hash },
    { from: payment.from },
    { transaction_successful: false },
  ]) {
    assert.equal(await lookup(transaction, [payment, { ...second, ...change }]), 'mismatch')
  }
  assert.equal(await lookup(transaction, [payment]), 'mismatch')
})

test('Missing or malformed Horizon results never confirm an archive entry', async () => {
  assert.equal(
    await checkEvidence(record, async () => new Response(null, { status: 404 })),
    'unavailable',
  )
  assert.equal(await checkEvidence(record, async () => new Response('<html>')), 'unavailable')
  assert.equal(await lookup({}, []), 'unavailable')
  assert.equal(
    await checkEvidence(record, async () => {
      throw new TypeError('offline')
    }),
    'unavailable',
  )
})
