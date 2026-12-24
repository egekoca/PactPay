import assert from 'node:assert/strict'
import test from 'node:test'
import { openAttempt } from '../../src/application/attempt.ts'
import { releaseOrder } from '../../src/application/release.ts'
import { readConfig } from '../../src/bootstrap/config.ts'
import { startWorker } from '../../src/bootstrap/worker.ts'
import { joinBooking, signPlan } from '../support/booking.ts'
import { createHarness } from '../support/harness.ts'

test('The worker settles a payment whose submission response was lost', async (t) => {
  const harness = await createHarness()
  const { ledger, store } = harness.services
  const services = {
    ...harness.services,
    ledger: {
      ...ledger,
      submit: async (signedXdr: string) => {
        await ledger.submit(signedXdr)
        return { kind: 'unresolved', detail: 'connection lost' } as const
      },
    },
  }
  const lines: string[] = []
  const worker = startWorker(
    { services, config: readConfig({}), sql: harness.sql, subscribe: () => () => undefined },
    60_000,
    (line) => lines.push(line),
  )
  t.after(async () => {
    worker.stop()
    await harness.close()
  })
  const orderId = await joinBooking(harness, 'LOST-REPLY')
  await openAttempt(services, { orderId, merchantId: harness.merchantId })
  await signPlan(harness, orderId, 'A', ['ege', 'emir', 'deniz'])
  await releaseOrder(services, { orderId, merchantId: harness.merchantId, variant: 'A' })

  await worker.tick()

  assert.match(lines.join('\n'), /"stage":"UNKNOWN"/)
  const snapshot = await store.readSnapshot(orderId)
  assert.equal(snapshot?.order.status, 'PAID')
  assert.equal(snapshot?.attempt?.stage, 'SETTLED')
  assert.equal(harness.network.submissions(), 1)
})
