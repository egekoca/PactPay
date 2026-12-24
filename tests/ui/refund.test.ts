import assert from 'node:assert/strict'
import test from 'node:test'
import type { OrderView } from '../../src/contracts/view.ts'
import type { WalletSigner } from '../../src/contracts/wallet.ts'
import { api } from '../../src/ui/api.ts'
import { copy } from '../../src/ui/copy.ts'
import { refundOrder } from '../../src/ui/refundOrder.ts'

const recipient = `G${'A'.repeat(55)}`
const order: OrderView = {
  id: 'order',
  bookingRef: 'REFUND',
  version: 1,
  status: 'PAID',
  network: 'TESTNET',
  destination: recipient,
  targetAssetLabel: 'XLM',
  targetTotalAmount: '300',
  settledAmount: '300',
  participants: [],
  plans: [],
  backupReleased: false,
  viewerRole: 'merchant',
}
const walletAt = (address: string): WalletSigner => ({
  name: 'test',
  connect: async () => ({ ok: true, value: { address, networkPassphrase: '' } }),
  sign: async (unsignedXdr, connection) => ({
    ok: true,
    value: { signedXdr: `${unsignedXdr}:${connection.networkPassphrase}`, signerAddress: address },
  }),
})

test('Only the account that was paid is asked to sign a refund', async (t) => {
  const bodies: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body))
    return Response.json({ bodyHash: 'hash', unsignedXdr: 'body', networkPassphrase: 'Test' })
  })
  const request = { api, order, phrases: copy.en }
  const stranger = walletAt(`G${'B'.repeat(55)}`)
  assert.equal(await refundOrder({ ...request, wallet: stranger }), copy.en.wrongMerchantWallet)
  assert.deepEqual(bodies, [])
  assert.equal(await refundOrder({ ...request, wallet: walletAt(recipient) }), '')
  assert.deepEqual(bodies, ['{}', '{"signedXdr":"body:Test"}'])
})
