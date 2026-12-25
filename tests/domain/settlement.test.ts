import assert from 'node:assert/strict'
import test from 'node:test'
import { formatUnits, parseUnits, sumUnits } from '../../src/domain/amount.ts'
import type { AssetRef } from '../../src/domain/asset.ts'
import {
  attemptHoldsChannel,
  attemptMoveAllowed,
  channelReleasable,
  orderMoveAllowed,
} from '../../src/domain/lifecycle.ts'
import { quoteAccepted, readQuoteGuard, withinTolerance } from '../../src/domain/quote.ts'
import { type SettlementFacts, verifySettlement } from '../../src/domain/receipt.ts'
import type { OrderTerms } from '../../src/domain/terms.ts'
import { buildWindows, windowsDisjoint } from '../../src/domain/windows.ts'

const issuer = 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX'
const merchant = 'GBOCJWHIBXAADAWF62W7H2UIAS7EXV4MRL6674P5I2EFHQ47YOV6JWFW'
const stranger = 'GBLZELJSQDJ6J4FQY7FGD5RHLMROJH54SQYLXIMYCGW5SK3HGBSENGFL'
const usd: AssetRef = { network: 'TESTNET', code: 'PPUSD', issuer }
const terms: OrderTerms = {
  destination: merchant,
  targetAsset: usd,
  targetTotalAmount: '300',
  plans: [{ variant: 'A', legs: [] }],
}
const hash = 'a'.repeat(64)
const credit = (destination: string, asset: AssetRef, amount: string) => ({
  destination,
  asset,
  amount,
})
const facts = (overrides: Partial<SettlementFacts> = {}): SettlementFacts => ({
  network: 'TESTNET',
  variant: 'A',
  succeeded: true,
  transactionHash: hash,
  ledgerSequence: 6_351_800,
  credits: [
    credit(merchant, usd, '100'),
    credit(merchant, usd, '100'),
    credit(merchant, usd, '100'),
  ],
  ...overrides,
})
const refuse = (overrides: Partial<SettlementFacts>, reason: string) => {
  const result = verifySettlement(terms, facts(overrides))
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, reason)
}

test('Three credits to the merchant in the agreed asset close the order', () => {
  const result = verifySettlement(terms, facts())
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.creditedUnits, 3_000_000_000n)
})
test('Inclusion without success is not a receipt', () => {
  refuse({ succeeded: false }, 'not_successful')
})
test('Credits to another account do not count towards the merchant total', () => {
  refuse({ credits: [credit(stranger, usd, '300')] }, 'no_credit')
})
test('A lookalike asset from a different issuer does not pay the order', () => {
  refuse({ credits: [credit(merchant, { ...usd, issuer: merchant }, '300')] }, 'no_credit')
})
test('A short or excessive credit is refused rather than rounded', () => {
  refuse({ credits: [credit(merchant, usd, '299.9999999')] }, 'wrong_total')
  refuse({ credits: [credit(merchant, usd, '300.0000001')] }, 'wrong_total')
})
test('A receipt from the wrong network is refused', () => {
  refuse({ network: 'PUBLIC' }, 'wrong_network')
})
test('A malformed hash is refused before anything else is read', () => {
  refuse({ transactionHash: 'not-a-hash' }, 'bad_hash')
})
test('The backup window opens exactly one ledger second after the main window', () => {
  const windows = buildWindows(1_000, 600, 600)
  assert.equal(windows.primaryEndSeconds, 1_600)
  assert.equal(windows.backupStartSeconds, 1_601)
  assert.equal(windows.backupEndSeconds, 2_201)
  assert.ok(windowsDisjoint(windows))
  assert.equal(windowsDisjoint({ ...windows, backupStartSeconds: 1_600 }), false)
  assert.throws(() => buildWindows(0, 600, 600))
})
test('An unresolved attempt keeps the channel and cannot be timed out', () => {
  assert.ok(attemptHoldsChannel('UNKNOWN'))
  assert.equal(attemptMoveAllowed('UNKNOWN', 'EXPIRED'), false)
  assert.equal(attemptMoveAllowed('UNKNOWN', 'VOID'), false)
  assert.ok(attemptMoveAllowed('UNKNOWN', 'SETTLED'))
  assert.ok(attemptMoveAllowed('UNKNOWN', 'FAILED'))
  assert.equal(attemptMoveAllowed('SETTLED', 'FAILED'), false)
  assert.equal(channelReleasable(['FAILED', 'UNKNOWN']), false)
  assert.ok(channelReleasable(['FAILED', 'EXPIRED']))
})
test('A paid order can only move on to a refund', () => {
  assert.ok(orderMoveAllowed('OPEN', 'PAID'))
  assert.equal(orderMoveAllowed('PAID', 'CANCELLED'), false)
  assert.ok(orderMoveAllowed('PAID', 'REFUNDED'))
})
test('A quote outside the reference band is refused before signing', () => {
  assert.ok(quoteAccepted('92.7', '90', 300))
  assert.equal(quoteAccepted('92.7000001', '90', 300), false)
  // The network refuses a payment whose cap is below the price, so such a cap is no offer.
  assert.equal(quoteAccepted('89.9999999', '90', 300), false)
  assert.equal(withinTolerance(readQuoteGuard('90', '90', 0)), true)
  assert.throws(() => readQuoteGuard('90', '90', 10_000))
  assert.throws(() => readQuoteGuard('0', '90', 300))
})
test('Units round trip exactly and never through a float', () => {
  assert.equal(formatUnits(parseUnits('150.25')), '150.2500000')
  assert.equal(sumUnits(['100', '100', '100']), parseUnits('300'))
  assert.equal(formatUnits(0n), '0.0000000')
  assert.throws(() => formatUnits(-1n))
})
