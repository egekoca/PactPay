import assert from 'node:assert/strict'
import test from 'node:test'
import type { WalletSigner } from '../../src/contracts/wallet.ts'
import { api } from '../../src/ui/api.ts'
import { copy } from '../../src/ui/copy.ts'
import { signPlan } from '../../src/ui/useSigning.ts'

test('A newer plan cannot open the wallet from an older review screen', async (context) => {
  const body = {
    variant: 'A',
    bodyHash: 'a'.repeat(64),
    unsignedXdr: 'test',
    networkPassphrase: 'test',
    yourTargetAmount: '100',
    yourSourceMaxAmount: null,
    yourReferenceAmount: null,
  }
  context.mock.method(globalThis, 'fetch', async () => Response.json(body))
  let prompts = 0
  const wallet: WalletSigner = {
    name: 'test',
    connect: async () => {
      throw new Error('no connection expected')
    },
    sign: async () => {
      prompts++
      return { ok: false, error: { kind: 'rejected', message: 'declined' } }
    },
  }
  const request = {
    api,
    variant: 'A',
    orderId: 'order',
    participantId: 'payer',
    address: 'address',
    wallet,
    phrases: copy.en,
    bodyHash: 'b'.repeat(64),
  } as const
  const message = await signPlan(request)
  assert.equal(prompts, 0)
  assert.equal(message, copy.en.planChanged)
  assert.equal(await signPlan({ ...request, bodyHash: body.bodyHash }), copy.en.rejected)
  assert.equal(prompts, 1)
})
