import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { Asset, Operation } from '@stellar/stellar-sdk'
import { createApp } from '../src/bootstrap/app.ts'
import { readConfig } from '../src/bootstrap/config.ts'
import { createContainer } from '../src/bootstrap/container.ts'
import { startWorker } from '../src/bootstrap/worker.ts'

import { apiClient } from './api-client.mjs'
import {
  assetCode,
  balanceOf,
  fund,
  log,
  send,
  server,
  signCopy,
  waitForReceipt,
} from './testnet-kit.mjs'

async function provision() {
  log('provisioning Testnet accounts and a market for the conversion')
  const issuer = await fund('issuer')
  const channel = await fund('channel')
  const ege = await fund('ege')
  const emir = await fund('emir')
  const hotel = await fund('hotel')
  const maker = await fund('maker')
  const asset = new Asset(assetCode, issuer.publicKey())
  for (const [name, keypair] of Object.entries({ ege, hotel, maker })) {
    await send(keypair, [Operation.changeTrust({ asset, limit: '1000000' })], `trustline ${name}`)
  }
  await send(
    issuer,
    [
      Operation.payment({ destination: ege.publicKey(), asset, amount: '1000' }),
      Operation.payment({ destination: maker.publicKey(), asset, amount: '50000' }),
    ],
    'distributed PPUSD to the payer and the market maker',
  )
  // Emir holds only XLM, so a route must exist for the conversion leg to be priced at all.
  await send(
    maker,
    [
      Operation.manageSellOffer({
        selling: asset,
        buying: Asset.native(),
        amount: '20000',
        price: '2',
      }),
    ],
    'market maker sells PPUSD for XLM at 2 XLM each',
  )
  return { issuer, channel, ege, emir, hotel, maker, asset }
}

async function referenceFor(asset, targetAmount) {
  // The market was created moments ago, so the path finder is given time to index it.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const found = await server.strictReceivePaths([Asset.native()], asset, targetAmount).call()
    const best = found.records
      .map((row) => row.source_amount)
      .sort((left, right) => Number(left) - Number(right))[0]
    if (best) return best
    await wait(2500)
  }
  throw new Error('no XLM route to the target asset')
}

async function run() {
  const world = await provision()
  const reference = await referenceFor(world.asset, '150')
  // The signed cap sits just above the live reference, inside the three percent band.
  const cap = (Math.ceil(Number(reference) * 1.01 * 100) / 100).toFixed(7)
  log(`\nlive reference for 150 ${assetCode} is ${reference} XLM, signing a cap of ${cap} XLM`)

  const config = readConfig({
    PACTPAY_NETWORK: 'TESTNET',
    PACTPAY_CHANNEL_SECRET: world.channel.secret(),
    PACTPAY_MERCHANT_KEY: 'fx-demo-key',
  })
  const container = await createContainer(config)
  const { app } = createApp(container)
  const worker = startWorker(container, 1500, (line) => log(`  worker ${line}`))
  await app.listen({ port: 0, host: '127.0.0.1' })
  const call = apiClient(app.server.address().port)

  const session = await call('POST', '/v1/merchant/session', { key: 'fx-demo-key' })
  const merchant = session.cookie
  const target = { network: 'TESTNET', code: assetCode, issuer: world.issuer.publicKey() }
  const created = await call(
    'POST',
    '/v1/orders',
    {
      bookingRef: `FX-${Date.now().toString(36).toUpperCase()}`,
      destination: world.hotel.publicKey(),
      targetAsset: target,
      targetTotalAmount: '300',
      participants: [
        { id: 'ege', displayName: 'Ege' },
        { id: 'emir', displayName: 'Emir' },
      ],
      plans: [
        {
          variant: 'A',
          legs: [
            { payerId: 'ege', sourceAsset: target, targetAmount: '150' },
            {
              payerId: 'emir',
              sourceAsset: { network: 'TESTNET', code: 'XLM' },
              sourceMaxAmount: cap,
              targetAmount: '150',
            },
          ],
        },
      ],
      primaryHoldSeconds: 300,
      backupHoldSeconds: 300,
    },
    merchant,
  )
  if (created.status !== 201) throw new Error(`create failed ${JSON.stringify(created.body)}`)
  const orderId = created.body.orderId
  log(`order ${orderId} created with one direct and one converting leg`)

  const cookies = {}
  for (const invite of created.body.invites) {
    const redeemed = await call('POST', '/v1/invites/redeem', { code: invite.code })
    cookies[invite.participantId] = redeemed.cookie
    await call(
      'POST',
      `/v1/orders/${orderId}/participants`,
      { address: world[invite.participantId].publicKey() },
      redeemed.cookie,
    )
  }
  const attempt = await call('POST', `/v1/orders/${orderId}/attempts`, {}, merchant)
  if (attempt.status !== 201) throw new Error(`attempt refused ${JSON.stringify(attempt.body)}`)
  log('attempt opened, so the live rate guard accepted the signed cap')

  const beforeHotel = await balanceOf(world.hotel.publicKey())
  const beforeEmirXlm = await balanceOf(world.emir.publicKey(), 'XLM')
  for (const participantId of ['ege', 'emir']) {
    const plan = await call(
      'GET',
      `/v1/orders/${orderId}/plans/A`,
      undefined,
      cookies[participantId],
    )
    log(`  ${participantId} sees reference ${plan.body.yourReferenceAmount ?? 'direct'}`)
    const signedXdr = signCopy(plan.body.unsignedXdr, world[participantId])
    await call(
      'POST',
      `/v1/plans/${plan.body.bodyHash}/approvals`,
      { participantId, variant: 'A', signedXdr },
      cookies[participantId],
    )
  }
  await call('POST', `/v1/orders/${orderId}/release`, { variant: 'A' }, merchant)

  const receipt = await waitForReceipt(call, orderId, merchant)
  const afterHotel = await balanceOf(world.hotel.publicKey())
  const afterEmirXlm = await balanceOf(world.emir.publicKey(), 'XLM')
  const spentXlm = (Number(beforeEmirXlm) - Number(afterEmirXlm)).toFixed(7)
  log(`\nmixed asset receipt ${receipt.transactionHash} ledger ${receipt.ledgerSequence}`)
  log(`merchant ${assetCode} ${beforeHotel} -> ${afterHotel}`)
  log(`emir spent ${spentXlm} XLM against a signed cap of ${cap}`)

  log('\nrequesting a refund while the converting payer holds no trustline for the asset')
  const blocked = await call('POST', `/v1/orders/${orderId}/refunds`, {}, merchant)
  log(`refund offer -> ${blocked.status} ${JSON.stringify(blocked.body)}`)

  log('opening the missing trustline, then requesting the refund again')
  await send(
    world.emir,
    [Operation.changeTrust({ asset: world.asset, limit: '1000000' })],
    'trustline emir',
  )
  const offer = await call('POST', `/v1/orders/${orderId}/refunds`, {}, merchant)
  if (offer.status !== 201) throw new Error(`refund offer refused ${JSON.stringify(offer.body)}`)
  const refundedEmirBefore = await balanceOf(world.emir.publicKey())
  const sent = await call(
    'POST',
    `/v1/orders/${orderId}/refunds`,
    { signedXdr: signCopy(offer.body.unsignedXdr, world.hotel) },
    merchant,
  )
  const refundedHotel = await balanceOf(world.hotel.publicKey())
  const refundedEge = await balanceOf(world.ege.publicKey())
  const refundedEmir = await balanceOf(world.emir.publicKey())
  log(`refund ${sent.status} ${JSON.stringify(sent.body)}`)
  log(`merchant ${assetCode} ${afterHotel} -> ${refundedHotel}`)
  log(`ege ${assetCode} ${refundedEge}, emir ${assetCode} ${refundedEmirBefore} -> ${refundedEmir}`)
  const repeat = await call('POST', `/v1/orders/${orderId}/refunds`, {}, merchant)
  log(`second refund request -> ${repeat.status} ${JSON.stringify(repeat.body)}`)

  writeFileSync(
    new URL('../docs/testnet-fx-refund-evidence.json', import.meta.url),
    `${JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        network: 'TESTNET',
        note: 'Mixed asset collection and a merchant signed refund, driven through the shipped API. Keypairs are generated by this script.',
        asset: { code: assetCode, issuer: world.issuer.publicKey() },
        orderId,
        liveReferenceXlm: reference,
        signedCapXlm: cap,
        actualXlmSpent: spentXlm,
        receipt,
        merchantBefore: beforeHotel,
        merchantAfterCollection: afterHotel,
        merchantAfterRefund: refundedHotel,
        blockedRefundBeforeTrustline: { status: blocked.status, body: blocked.body },
        refundResponse: { status: sent.status, body: sent.body },
        egeAfterRefund: refundedEge,
        emirAfterRefund: refundedEmir,
        repeatRefundStatus: repeat.status,
      },
      null,
      2,
    )}\n`,
  )
  log('\nwrote docs/testnet-fx-refund-evidence.json')
  worker.stop()
  await app.close()
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('fx and refund run failed:', error.message)
    process.exit(1)
  })
