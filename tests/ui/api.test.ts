import assert from 'node:assert/strict'
import test from 'node:test'
import { api } from '../../src/ui/api.ts'

const unexpected = { code: 'unknown', detail: 'unexpected response' }

test('An error page from the host is reported as a failure instead of thrown', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>', { status: 504 }))
  assert.deepEqual(await api.readOrder('order'), {
    ok: false,
    error: { ...unexpected, status: 504 },
  })
})

test('A successful response with the wrong shape is refused', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ orderId: 7 }))
  for (const read of [api.readOrder('order'), api.redeemInvite('code'), api.readPlan('order', 'A')])
    assert.deepEqual(await read, { ok: false, error: { ...unexpected, status: 200 } })
})
