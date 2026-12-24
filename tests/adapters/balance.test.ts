import assert from 'node:assert/strict'
import test from 'node:test'
import { canSpend } from '../../src/adapters/stellar/horizon.ts'

const native = { network: 'TESTNET' as const, code: 'XLM', issuer: undefined }
const account = (balance: string, change = {}) => ({
  balances: [{ asset_type: 'native', balance }],
  subentry_count: 2,
  num_sponsoring: 0,
  num_sponsored: 0,
  ...change,
})
const hundred = 1_000_000_000n

test('The reserve the network locks is never counted as spendable XLM', () => {
  assert.equal(canSpend(account('102.0000000'), native, hundred), true)
  assert.equal(canSpend(account('101.9999999'), native, hundred), false)
  assert.equal(canSpend(account('101.0000000', { num_sponsored: 2 }), native, hundred), true)
})

test('An amount already promised to an offer cannot pay a share', () => {
  const issuer = `G${'A'.repeat(55)}`
  const row = {
    asset_type: 'credit_alphanum12',
    asset_code: 'PPUSD',
    asset_issuer: issuer,
    balance: '100.0000000',
  }
  const asset = { network: 'TESTNET' as const, code: 'PPUSD', issuer }
  assert.equal(canSpend(account('5', { balances: [row] }), asset, hundred), true)
  const promised = { ...row, selling_liabilities: '1.0000000' }
  assert.equal(canSpend(account('5', { balances: [promised] }), asset, hundred), false)
})
