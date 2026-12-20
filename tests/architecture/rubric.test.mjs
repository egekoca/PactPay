import assert from 'node:assert/strict'
import test from 'node:test'
import { criteria, limits, score } from '../../scripts/rubric.mjs'

test('The internal worksheet respects the four published category caps', () => {
  const entries = Object.fromEntries(
    criteria.map(([id, points]) => [id, { points, evidence: 'test only' }]),
  )
  assert.deepEqual(score(entries), { points: limits, total: 100, open: [] })
})
test('An empty or partial review has no total', () => {
  assert.equal(score({}).total, null)
  assert.equal(score({ C1: { points: 0, evidence: 'Not observed' } }).total, null)
})
test('Unknown ids, invented excess points and missing evidence fail validation', () => {
  assert.throws(() => score({ W5: { points: 0, evidence: 'test' } }))
  assert.throws(() => score({ C1: { points: 5, evidence: 'test' } }))
  assert.throws(() => score({ I1: { points: 7, evidence: '  ' } }))
})
