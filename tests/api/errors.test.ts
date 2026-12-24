import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../src/bootstrap/app.ts'
import { readConfig } from '../../src/bootstrap/config.ts'
import { createHarness } from '../support/harness.ts'

test('Malformed input is answered as a client error and faults never leak details', async (t) => {
  const harness = await createHarness()
  const { app, sessions } = createApp({
    services: {
      ...harness.services,
      store: {
        ...harness.services.store,
        findInvite: async () => {
          throw new Error('postgres://user:password@host')
        },
      },
    },
    config: readConfig({}),
    sql: harness.sql,
    subscribe: () => () => undefined,
  })
  t.after(async () => {
    await app.close()
    await harness.close()
  })
  const headers = { 'content-type': 'application/json' }
  const badJson = await app.inject({
    method: 'POST',
    url: '/v1/invites/redeem',
    headers,
    payload: '{',
  })
  assert.equal(badJson.statusCode, 400)
  assert.equal(badJson.json().code, 'bad_request')

  const cookie = { cookie: 'pp_session=%E0%A4%A' }
  assert.equal(
    (await app.inject({ method: 'GET', url: '/v1/demo', headers: cookie })).statusCode,
    200,
  )

  const token = sessions.open({ role: 'merchant', merchantId: harness.merchantId, open: false })
  const unknownId = await app.inject({
    method: 'GET',
    url: '/v1/orders/not-an-id',
    headers: { cookie: `pp_session=${token}` },
  })
  assert.equal(unknownId.statusCode, 404)

  const fault = await app.inject({
    method: 'POST',
    url: '/v1/invites/redeem',
    headers,
    payload: { code: 'c'.repeat(24) },
  })
  assert.equal(fault.statusCode, 500)
  assert.equal(fault.json().code, 'internal')
  assert.doesNotMatch(fault.body, /postgres/)
})
