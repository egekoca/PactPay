import assert from 'node:assert/strict'
import test from 'node:test'
import { canHold, canSpend, directSourceAmount } from '../../src/adapters/stellar/horizon.ts'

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

test('A recipient needs an authorized trustline with room for the whole total', () => {
  const issuer = `G${'A'.repeat(55)}`
  const asset = { network: 'TESTNET' as const, code: 'PPUSD', issuer }
  const row = {
    asset_type: 'credit_alphanum12',
    asset_code: 'PPUSD',
    asset_issuer: issuer,
    balance: '50.0000000',
    limit: '150.0000000',
  }
  const holds = (change: object) =>
    canHold(account('5', { balances: [{ ...row, ...change }] }), asset, hundred)
  assert.equal(holds({}), true)
  assert.equal(holds({ is_authorized: false }), false)
  assert.equal(holds({ limit: '149.9999999' }), false)
  assert.equal(holds({ buying_liabilities: '0.0000001' }), false)
  assert.equal(canHold(account('5'), asset, hundred), false)
  assert.equal(canHold(account('5'), native, hundred), true)
})

test('Only a route the signed payment can take counts as a price', () => {
  const direct = { source_amount: '120.0000000', path: [] }
  const hop = { source_amount: '100.0000000', path: [{ asset_type: 'native' }] }
  assert.equal(directSourceAmount([hop, direct]), '120.0000000')
  assert.equal(directSourceAmount([hop]), undefined)
})
