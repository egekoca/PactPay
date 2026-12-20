import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { xdr } from '@stellar/stellar-sdk'
import { decodeMeta, explain, payments, status } from './inspect.mjs'
import { approved, decode, guardQuote, matches, network, plans, signedBy } from './plans.mjs'

const readFixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const r = readFixture('local.json')
const a = r.accounts,
  row = Object.fromEntries(r.events.map((x) => [x.name, x]))
const body = (id) => decode(row[id].envelope)
const units = (v) => String(BigInt(v) * 10000000n)
test('All stored XDR envelopes match hashes and Core results', () => {
  assert.equal(r.network, network)
  assert.equal(r.protocol, 30)
  assert.equal(r.events.length, 10)
  for (const e of r.events) {
    const t = decode(e.envelope)
    assert.equal(Buffer.from(t.hash()).toString('hex'), e.hash)
    if (e.metadata) {
      const meta = decodeMeta(e.metadata)
      assert.ok(approved(t), e.name)
      assert.equal(Buffer.from(meta.result.transactionHash.value).toString('hex'), e.hash)
      assert.equal(status(meta), e.result)
      assert.equal(String(meta.result.result.feeCharged), e.feeStroops)
      assert.deepEqual(explain(meta), e.operations)
      assert.deepEqual(payments(meta, a), e.effects)
    } else {
      const result = xdr.TransactionResult.fromXDR(e.rejection, 'base64')
      assert.equal(result.result.type, e.result)
      assert.equal(e.ledger, undefined)
    }
  }
})
test('Three payers, four operations, one merchant credit total and a separate fee sponsor', () => {
  const t = body('main')
  assert.equal(t.source, a.channel)
  assert.equal(t.operations.length, 4)
  assert.equal(t.signatures.length, 4)
  assert.deepEqual(
    t.operations.map((op) => op.source),
    [a.A, a.B, a.C, a.C],
  )
  assert.equal(new Set(t.operations.map((op) => op.destination)).size, 1)
  assert.ok(t.operations.every((op) => op.destination === a.hotel))
  for (const op of t.operations) {
    const asset = op.asset ?? op.destAsset
    assert.equal(asset.code, 'DUSD')
    assert.equal(asset.issuer, a.issuer)
  }
  assert.equal(row.main.result, 'txSuccess')
  assert.equal(row.main.effects.hotel.DUSD, units(300))
  assert.equal(row.main.effects.A.DUSD, units(700))
  assert.equal(row.main.effects.B.XLM, units(1450))
  assert.equal(row.main.effects.C.DEUR, units(137))
  assert.equal(row.main.effects.C.DUSD, units(0))
})
test('Mutually exclusive approvals bind the full itinerary and separate the windows', () => {
  for (const [primary, backup, id, limit] of [
    ['main', 'secondCollectionBlocked', 'VILLA-001', '64'],
    ['missingC', 'fallback', 'VILLA-002', '64'],
    ['priceLimit', 'staleAfterFailure', 'VILLA-003', '60'],
  ]) {
    const t = body(primary),
      b = body(backup)
    assert.equal(t.source, b.source)
    assert.equal(t.sequence, b.sequence)
    assert.equal(Number(t.timeBounds.maxTime) + 1, Number(b.timeBounds.minTime))
    const expected = plans(a, BigInt(t.sequence) - 1n, Number(t.timeBounds.maxTime) - 5, id, limit)
    assert.ok(matches(expected.main, t))
    assert.ok(matches(expected.fallback, b))
    assert.ok(approved(b))
    assert.ok(!signedBy(b, a.C))
    assert.equal(b.operations[0].amount, '150.0000000')
    assert.equal(b.operations[1].destAmount, '150.0000000')
  }
  assert.equal(row.secondCollectionBlocked.result, 'txBadSeq')
})
test('Missing C rejected. Separate A and B fallback settled in its own window', () => {
  assert.equal(approved(body('missingC')), false)
  assert.ok(row.missingC.operations.includes('opBadAuth'))
  assert.ok(row.missingC.rejection)
  assert.equal(row.fallback.result, 'txSuccess')
  assert.ok(row.fallback.closed >= Number(body('fallback').timeBounds.minTime))
  assert.equal(row.fallback.effects.hotel.DUSD, units(300))
  assert.equal(row.fallback.effects.C, undefined)
})
test('Redirecting the funds invalidates all existing signatures', () => {
  const tampered = body('wrongDestination')
  assert.equal(row.wrongDestination.result, 'txBadAuth')
  assert.ok(['channel', 'A', 'B', 'C'].every((k) => !signedBy(tampered, a[k])))
  assert.equal(matches(body('main'), tampered), false)
})
test('Refund is a new, merchant-authorized DUSD transaction to the three original payers', () => {
  const t = body('refund')
  assert.ok(signedBy(t, a.hotel))
  assert.deepEqual(
    t.operations.map((op) => op.destination),
    [a.A, a.B, a.C],
  )
  assert.ok(
    t.operations.every(
      (op) => op.source === a.hotel && op.asset.code === 'DUSD' && op.amount === '100.0000000',
    ),
  )
  assert.equal(row.refund.effects.hotel.DUSD, '0')
})
test('Final FX limit prevents partial payment. Only the channel fee and sequence are consumed', () => {
  const f = row.priceLimit
  assert.equal(f.result, 'txFailed')
  assert.equal(f.operations.at(-1), 'pathPaymentStrictReceiveOverSendmax')
  assert.deepEqual(Object.keys(f.effects), ['channel'])
  assert.equal(
    BigInt(row.fallback.effects.channel.XLM) - BigInt(f.effects.channel.XLM),
    BigInt(f.feeStroops),
  )
  assert.equal(BigInt(row.fallback.effects.channel.seq) + 1n, BigInt(f.effects.channel.seq))
  assert.equal(row.staleAfterFailure.result, 'txBadSeq')
})
test('Quote consistency guard rejects the recorded anomaly and malformed inputs', () => {
  const q = readFixture('eurc-testnet.json').quotes[0]
  assert.equal(guardQuote(q.source_amount, '90', 300), false)
  assert.ok(guardQuote('92.7000000', '90', 300))
  assert.ok(!guardQuote('92.7000001', '90', 300))
  assert.ok(!guardQuote('0', '90', 300))
  assert.throws(() => guardQuote('1e4', '90'))
})
