import assert from 'node:assert/strict'
import test from 'node:test'
import { toOrderTerms } from '../../src/adapters/view/fromInput.ts'
import { checkTerms } from '../../src/domain/terms.ts'
import {
  addGuest,
  defaultDraft,
  removeGuest,
  splitEvenly,
  toOrder,
} from '../../src/ui/orderDraft.ts'

const destination = `G${'A'.repeat(55)}`

test('Uneven totals are split without losing or adding a unit', () => {
  assert.deepEqual(splitEvenly('300', 3), ['100', '100', '100'])
  assert.deepEqual(splitEvenly('100', 3), ['33.3333334', '33.3333333', '33.3333333'])
  assert.deepEqual(splitEvenly('0.5', 2), ['0.25', '0.25'])
  assert.deepEqual(splitEvenly('1,5', 2), [])
})

test('Every accepted draft satisfies the payment rules of the server', () => {
  for (const total of ['300', '100', '0.0000009', '922337203685.4775807']) {
    let draft = { ...defaultDraft, destination, total }
    for (let guests = 3; guests <= 8; guests += 1) {
      const order = toOrder(draft, 'DRAFT')
      assert.ok(order, `${total} for ${guests}`)
      assert.equal(checkTerms(toOrderTerms(order)).ok, true)
      assert.deepEqual(
        order.plans.map((plan) => plan.legs.length),
        [guests, guests - 1],
      )
      draft = addGuest(draft)
      draft = {
        ...draft,
        guests: draft.guests.map((guest) => ({ ...guest, name: guest.name || guest.id })),
      }
    }
  }
})

test('Drafts the server would refuse are stopped before a session opens', () => {
  const draft = { ...defaultDraft, destination }
  assert.equal(toOrder(defaultDraft, 'DRAFT'), undefined)
  assert.equal(toOrder({ ...draft, total: 'abc' }, 'DRAFT'), undefined)
  assert.equal(toOrder({ ...draft, assetCode: 'PPUSD' }, 'DRAFT'), undefined)
  assert.equal(toOrder(addGuest(draft), 'DRAFT'), undefined)
  const alone = removeGuest(removeGuest(draft, 'guest-1'), 'guest-2')
  assert.equal(toOrder(alone, 'DRAFT'), undefined)
  const withoutLeaver = toOrder(removeGuest(draft, 'guest-3'), 'DRAFT')
  assert.deepEqual(
    withoutLeaver?.plans.map((plan) => plan.variant),
    ['A'],
  )
})
