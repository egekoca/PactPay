import assert from 'node:assert/strict'
import test from 'node:test'
import { readConfig } from '../../src/bootstrap/config.ts'
import { createSessionStore } from '../../src/bootstrap/sessions.ts'

test('An empty session secret never signs cookies with a guessable key', () => {
  const { sessionSecret } = readConfig({ PACTPAY_SESSION_SECRET: '' })
  const server = createSessionStore(() => 0, sessionSecret)
  const forged = createSessionStore(() => 0, '').open({
    role: 'merchant',
    merchantId: 'forged',
    open: false,
  })
  assert.equal(server.read(forged), undefined)
})
