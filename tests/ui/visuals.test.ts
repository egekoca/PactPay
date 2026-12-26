import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { bookingRefSchema } from '../../src/contracts/order.ts'
import { circleUsdcIssuer, knownToken } from '../../src/contracts/tokens.ts'
import type { OrderView } from '../../src/contracts/view.ts'
import { bookingKinds, kindOf, newBookingRef } from '../../src/ui/bookingKind.ts'
import { payerState, settlementLines } from '../../src/ui/settlementLines.ts'

const stranger = `G${'A'.repeat(55)}`

test('Only the issuer Circle uses on that network earns the USDC logo', () => {
  assert.equal(knownToken(`USDC:${circleUsdcIssuer.TESTNET}`, 'TESTNET'), 'usdc')
  assert.equal(knownToken(`USDC:${circleUsdcIssuer.TESTNET}`, 'PUBLIC'), undefined)
  assert.equal(knownToken(`USDC:${stranger}`, 'TESTNET'), undefined)
  assert.equal(knownToken('USDC', 'TESTNET'), undefined)
})

test('An issued asset called XLM is not shown as the native one', () => {
  assert.equal(knownToken('XLM', 'TESTNET'), 'xlm')
  assert.equal(knownToken(`XLM:${stranger}`, 'TESTNET'), undefined)
})

test('Every booking kind survives its reference and has a picture', () => {
  for (const kind of bookingKinds) {
    const reference = newBookingRef(kind, 1_798_242_967_363)
    assert.equal(bookingRefSchema.safeParse(reference).success, true)
    assert.equal(kindOf(reference), kind)
    assert.ok(existsSync(`public/art/${kind}.svg`), kind)
  }
  assert.equal(kindOf('LISBON-ABC'), 'stay')
  assert.equal(kindOf('LIS-ABC'), 'stay')
  assert.equal(kindOf('unknown'), 'other')
})

const leg = (payerId: string, targetAmount: string) => ({
  payerId,
  targetAmount,
  sourceLabel: 'XLM',
  converts: false,
})
const plan = (variant: 'A' | 'B', legs: ReturnType<typeof leg>[], signedBy: string[]) => ({
  variant,
  legs,
  startSeconds: 1,
  endSeconds: 2,
  signedBy,
  requiredPayers: legs.map((entry) => entry.payerId),
  open: false,
})
const open: OrderView = {
  id: 'order',
  bookingRef: 'RENT-1',
  version: 1,
  status: 'OPEN',
  network: 'TESTNET',
  destination: stranger,
  targetAssetLabel: 'XLM',
  targetTotalAmount: '300',
  settledAmount: '0',
  participants: ['ege', 'emir', 'deniz'].map((id) => ({ id, displayName: id })),
  plans: [
    plan('A', [leg('ege', '100'), leg('emir', '100'), leg('deniz', '100')], ['deniz']),
    plan('B', [leg('ege', '150'), leg('emir', '150')], []),
  ],
  backupReleased: true,
  viewerRole: 'merchant',
}
const paid: OrderView = {
  ...open,
  status: 'PAID',
  receipt: {
    variant: 'B',
    network: 'TESTNET',
    transactionHash: 'a'.repeat(64),
    ledgerSequence: 1,
    confirmedAtSeconds: 1,
    destination: stranger,
    assetLabel: 'XLM',
    creditedAmount: '300',
  },
}

test('A receipt lists the payers of the settled plan and nobody else', () => {
  assert.deepEqual(settlementLines(open), [])
  assert.deepEqual(
    settlementLines(paid).map(({ id, amount, seat }) => [id, amount, seat]),
    [
      ['ege', '150', 0],
      ['emir', '150', 1],
    ],
  )
})

test('A guest who signed plan A is not called a payer when plan B settled', () => {
  assert.equal(payerState(open, 'deniz'), 'signed')
  assert.equal(payerState(open, 'ege'), 'waiting')
  assert.equal(payerState(paid, 'deniz'), 'notCharged')
  assert.equal(payerState(paid, 'ege'), 'paid')
  assert.equal(payerState({ ...paid, refund: { state: 'SUBMITTED' } }, 'ege'), 'paid')
  assert.equal(payerState({ ...paid, refund: { state: 'CONFIRMED' } }, 'ege'), 'refunded')
})
