import assert from 'node:assert/strict'
import test from 'node:test'
import { textIssues } from '../../scripts/content.mjs'
import { sourceIssues } from '../../scripts/layers.mjs'

const domain = 'src/domain/approval.ts'
const codes = (items) => items.map((item) => item.split(' ')[0])
const violations = (snippet) => codes(sourceIssues(domain, snippet))

test('Reject emoji but keep ordinary amounts and Turkish text', () => {
  assert.deepEqual(textIssues('README.md', 'İki imza, 0 USDC'), [])
  assert.deepEqual(codes(textIssues('README.md', String.fromCodePoint(0x1f427))), ['CC01'])
})
test('Short rationale passes, repetitive comments and untracked notes fail', () => {
  assert.deepEqual(textIssues(domain, '// A timeout leaves the outcome open.'), [])
  assert.deepEqual(codes(textIssues(domain, '// statement\n'.repeat(4))), ['CC02'])
  assert.deepEqual(codes(textIssues(domain, '// TODO remove')), ['CC02'])
  assert.deepEqual(textIssues(domain, '// TODO(PP12) verify after restart'), [])
})
test('CSS properties are not SQL comments', () => {
  assert.deepEqual(textIssues('app.css', ' --pp-red: #e62030;\n'.repeat(5)), [])
  assert.deepEqual(codes(textIssues('demo.sql', '-- comment\n'.repeat(5))), ['CC02'])
})
test('Never echo a candidate secret in diagnostics', () => {
  const sample = `S${'A'.repeat(55)}`
  const errors = textIssues(domain, sample)
  assert.deepEqual(codes(errors), ['SEC01'])
  assert.ok(!errors.join('').includes(sample))
})
test('Static and dynamic imports cannot cross from domain to infrastructure', () => {
  for (const snippet of [
    "import 'react'",
    "export {run} from '../adapters/db'",
    "import('node:fs')",
    "require('../brand/use')",
    'import(plugin)',
  ]) {
    assert.ok(violations(snippet).includes('AR01'))
  }
  assert.deepEqual(violations("import {parseUnits} from './amount.ts'"), [])
})
test('External effects and unsafe conversions are caught', () => {
  assert.ok(violations('fetch(url)').includes('AR02'))
  assert.ok(violations('Date.now()').includes('AR02'))
  assert.ok(violations('parseFloat(amount)').includes('CC05'))
  assert.ok(violations('console.log(order)').includes('CC06'))
})
test('Unsafe type shortcuts and suppression directives are rejected', () => {
  for (const snippet of ['let value: any', 'let value = input!', '// @ts-ignore\ncall()']) {
    assert.ok(violations(snippet).includes('CC04'))
  }
})
test('Large functions trigger a review', () => {
  const snippet = `function decide(){\n${'doWork()\n'.repeat(59)}}`
  assert.deepEqual(violations(snippet), ['CC03'])
})
test('The user interface sees contracts and never imports the database', () => {
  assert.deepEqual(
    sourceIssues('src/ui/room.tsx', "import type {View} from '../contracts/order.ts'"),
    [],
  )
  assert.deepEqual(codes(sourceIssues('src/ui/room.tsx', "import '../adapters/db.ts'")), ['AR01'])
})
