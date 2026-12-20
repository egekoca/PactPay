import assert from 'node:assert/strict'
import test from 'node:test'
import { exactSplit, parseUnits } from '../src/domain/amount.ts'
import { type Context, decide, type PlanFacts } from '../src/domain/decision.ts'

const p: PlanFacts = {
  termsMatch: true,
  signedByAllPayers: true,
  quoteValid: true,
  spendable: true,
  recipientsReady: true,
}
const ready: Context = {
  fact: 'unused',
  cancelled: false,
  ledgerTime: 500,
  primaryEnd: 500,
  backupEnd: 600,
  ledgerFresh: true,
  sourceSequenceMatches: true,
  backupEnabled: true,
  backupReleasedByMerchant: true,
  inventoryHeld: true,
  A: p,
  B: p,
}
function check(name: string, patch: Partial<Context>, out: ReturnType<typeof decide>) {
  test(name, () => assert.deepEqual(decide({ ...ready, ...patch }), out))
}
check(
  'A is eligible at its last ledger second',
  {},
  { action: 'prepare_channel_signature', plan: 'A' },
)
check('B starts at T+1', { ledgerTime: 501 }, { action: 'prepare_channel_signature', plan: 'B' })
check(
  'B is optional',
  { ledgerTime: 501, backupEnabled: false },
  { action: 'stop', reason: 'expired' },
)
check(
  'A signatures do not qualify B',
  { ledgerTime: 501, B: { ...p, signedByAllPayers: false } },
  { action: 'wait', reason: 'payer_signatures' },
)
check(
  'B needs merchant release',
  { ledgerTime: 501, backupReleasedByMerchant: false },
  { action: 'wait', reason: 'merchant_release' },
)
check(
  'Unknown wins over timeouts and cancellation',
  { fact: 'unresolved', ledgerTime: 640, cancelled: true },
  { action: 'wait', reason: 'reconcile' },
)
check(
  'Network failure consumed the sequence',
  { fact: 'included_failure', ledgerTime: 505 },
  { action: 'rebuild', reason: 'consumed' },
)
check('Block duplicate', { fact: 'paid', ledgerTime: 550 }, { action: 'stop', reason: 'paid' })
check(
  'Reject edited amount or destination',
  { A: { ...p, termsMatch: false } },
  { action: 'stop', reason: 'invalid_terms' },
)
check(
  'Reconcile unexpected sequence',
  { sourceSequenceMatches: false },
  { action: 'wait', reason: 'reconcile' },
)
check(
  'Requote after expiry',
  { B: { ...p, quoteValid: false }, ledgerTime: 510 },
  { action: 'rebuild', reason: 'stale_quote' },
)
check('No availability', { inventoryHeld: false }, { action: 'wait', reason: 'inventory' })
check(
  'Disabled trustline',
  { A: { ...p, recipientsReady: false } },
  { action: 'rebuild', reason: 'not_payable' },
)
check(
  'No payment after cancellation before channel approval',
  { cancelled: true },
  { action: 'stop', reason: 'cancelled' },
)
check('Past both windows', { ledgerTime: 601 }, { action: 'stop', reason: 'expired' })
check('Stale ledger', { ledgerFresh: false }, { action: 'wait', reason: 'reconcile' })
check('Window mismatch', { backupEnd: 400 }, { action: 'stop', reason: 'invalid_clock' })
test('Positive exact amounts only', () => {
  assert.equal(parseUnits('0.0000001'), 1n)
  assert.equal(parseUnits('150.25'), 1502500000n)
  assert.equal(parseUnits('922337203685.4775807'), 9223372036854775807n)
  for (const invalid of ['922337203685.4775808', '1.00000001', '-2', '0', '1e2', '2,3', '01', ''])
    assert.throws(() => parseUnits(invalid))
})
check(
  'Sequence uncertainty survives local expiry',
  { ledgerTime: 701, sourceSequenceMatches: false },
  { action: 'wait', reason: 'reconcile' },
)
check(
  'The last backup second remains eligible',
  { ledgerTime: 600 },
  { action: 'prepare_channel_signature', plan: 'B' },
)
check(
  'Backup cannot spend a missing balance',
  { ledgerTime: 510, B: { ...p, spendable: false } },
  { action: 'rebuild', reason: 'not_payable' },
)
check(
  'Invalid ledger clock cannot release funds',
  { ledgerTime: Number.NaN },
  { action: 'stop', reason: 'invalid_clock' },
)
check(
  'An expired main quote cannot silently switch plans',
  { A: { ...p, quoteValid: false } },
  { action: 'rebuild', reason: 'stale_quote' },
)
test('A and B target the same exact units', () => {
  assert.equal(exactSplit('300', ['100', '100', '100']), true)
  assert.equal(exactSplit('300', ['150', '150']), true)
  assert.equal(exactSplit('300', ['150', '149.9999999']), false)
  assert.equal(exactSplit('0.3', ['0.1', '0.2']), true)
  assert.equal(exactSplit('300', []), false)
  assert.throws(() => exactSplit('300', ['300', '0']))
})
