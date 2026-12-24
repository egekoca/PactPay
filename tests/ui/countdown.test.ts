import assert from 'node:assert/strict'
import test from 'node:test'
import { clockLabel } from '../../src/ui/format.ts'

test('Remaining time reads as a clock and keeps the hours', () => {
  assert.equal(clockLabel(0), '00:00')
  assert.equal(clockLabel(61), '01:01')
  assert.equal(clockLabel(3600), '1:00:00')
  assert.equal(clockLabel(86_399), '23:59:59')
})
