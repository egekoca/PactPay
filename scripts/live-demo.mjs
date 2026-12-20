import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk'
import { createApp } from '../src/bootstrap/app.ts'
import { readConfig } from '../src/bootstrap/config.ts'
import { createContainer } from '../src/bootstrap/container.ts'
import { startWorker } from '../src/bootstrap/worker.ts'

const HORIZON = 'https://horizon-testnet.stellar.org'
const CODE = 'PPUSD'
const server = new Horizon.Server(HORIZON)
const log = (...parts) => console.log(...parts)

async function fund(label) {
  const keypair = Keypair.random()
  const response = await fetch(`https://friendbot.stellar.org?addr=${keypair.publicKey()}`)
  if (!response.ok) throw new Error(`friendbot refused ${label}`)
  log(`  funded ${label} ${keypair.publicKey()}`)
  return keypair
}

async function send(source, operations, label) {
  const account = await server.loadAccount(source.publicKey())
  const builder = new TransactionBuilder(account, {
    networkPassphrase: Networks.TESTNET,
    fee: '100000',
  }).setTimeout(90)
  for (const operation of operations) builder.addOperation(operation)
  const transaction = builder.build()
  transaction.sign(source)
  await server.submitTransaction(transaction)
  log(`  ${label}`)
}

async function provision() {
  log('provisioning Testnet accounts')
  const issuer = await fund('issuer')
  const channel = await fund('channel')
  const ege = await fund('ege')
  const emir = await fund('emir')
  const deniz = await fund('deniz')
  const hotel = await fund('hotel')
  const asset = new Asset(CODE, issuer.publicKey())
  for (const [name, keypair] of Object.entries({ ege, emir, deniz, hotel })) {
    await send(keypair, [Operation.changeTrust({ asset, limit: '100000' })], `trustline ${name}`)
  }
  await send(
    issuer,
    [ege, emir, deniz].map((keypair) =>
      Operation.payment({ destination: keypair.publicKey(), asset, amount: '1000' }),
    ),
    'distributed 1000 PPUSD each',
  )
  return { issuer, channel, ege, emir, deniz, hotel }
}

function clientFor(port) {
  const base = `http://127.0.0.1:${port}`
  return async (method, path, body, cookie) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const raw = await response.text()
    return {
      status: response.status,
      body: raw ? JSON.parse(raw) : {},
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    }
  }
}

async function balanceOf(address) {
  const account = await server.loadAccount(address)
  const row = account.balances.find((entry) => entry.asset_code === CODE)
  return row ? row.balance : '0'
}

function orderBody(world, issuerKey) {
  const asset = { network: 'TESTNET', code: CODE, issuer: issuerKey }
  const direct = (payerId, targetAmount) => ({ payerId, sourceAsset: asset, targetAmount })
  return {
    bookingRef: `LIVE-${Date.now().toString(36).toUpperCase()}`,
    destination: world.hotel.publicKey(),
    targetAsset: asset,
    targetTotalAmount: '300',
    participants: [
      { id: 'ege', displayName: 'Ege' },
      { id: 'emir', displayName: 'Emir' },
      { id: 'deniz', displayName: 'Deniz' },
    ],
    plans: [
      { variant: 'A', legs: [direct('ege', '100'), direct('emir', '100'), direct('deniz', '100')] },
      { variant: 'B', legs: [direct('ege', '150'), direct('emir', '150')] },
    ],
    primaryHoldSeconds: 300,
    backupHoldSeconds: 300,
  }
}

async function run() {
  const world = await provision()
  const config = readConfig({
    PACTPAY_NETWORK: 'TESTNET',
    PACTPAY_CHANNEL_SECRET: world.channel.secret(),
    PACTPAY_MERCHANT_KEY: 'live-demo-key',
  })
  const container = await createContainer(config)
  const { app } = createApp(container)
  const worker = startWorker(container, 1500, (line) => log(`  worker ${line}`))
  await app.listen({ port: 0, host: '127.0.0.1' })
  const call = clientFor(app.server.address().port)
  log('\nserver started against Testnet')

  const session = await call('POST', '/v1/merchant/session', { key: 'live-demo-key' })
  const merchant = session.cookie
  const created = await call(
    'POST',
    '/v1/orders',
    orderBody(world, world.issuer.publicKey()),
    merchant,
  )
  if (created.status !== 201) throw new Error(`create failed ${JSON.stringify(created.body)}`)
  const orderId = created.body.orderId
  log(`order ${orderId} created with ${created.body.invites.length} invites`)

  const cookies = {}
  for (const invite of created.body.invites) {
    const redeemed = await call('POST', '/v1/invites/redeem', { code: invite.code })
    cookies[invite.participantId] = redeemed.cookie
    const keypair = world[invite.participantId]
    const bound = await call(
      'POST',
      `/v1/orders/${orderId}/participants`,
      { address: keypair.publicKey() },
      redeemed.cookie,
    )
    log(
      `  ${invite.participantId} joined with ${keypair.publicKey().slice(0, 8)} -> ${bound.status}`,
    )
  }

  const attempt = await call('POST', `/v1/orders/${orderId}/attempts`, {}, merchant)
  if (attempt.status !== 201) throw new Error(`attempt failed ${JSON.stringify(attempt.body)}`)
  log(`attempt ${attempt.body.revision} on channel sequence ${attempt.body.sequence}`)

  const before = await balanceOf(world.hotel.publicKey())
  for (const participantId of ['ege', 'emir', 'deniz']) {
    const cookie = cookies[participantId]
    const plan = await call('GET', `/v1/orders/${orderId}/plans/A`, undefined, cookie)
    const copy = TransactionBuilder.fromXDR(plan.body.unsignedXdr, plan.body.networkPassphrase)
    copy.sign(world[participantId])
    const approved = await call(
      'POST',
      `/v1/plans/${plan.body.bodyHash}/approvals`,
      { participantId, variant: 'A', signedXdr: copy.toXDR() },
      cookie,
    )
    log(
      `  ${participantId} signed ${plan.body.yourTargetAmount} -> ${approved.body.signedCount}/${approved.body.required}`,
    )
  }

  const released = await call('POST', `/v1/orders/${orderId}/release`, { variant: 'A' }, merchant)
  log(`release -> ${released.status} ${JSON.stringify(released.body)}`)

  let receipt
  for (let attemptNumber = 0; attemptNumber < 40 && !receipt; attemptNumber += 1) {
    await wait(1500)
    const found = await call('GET', `/v1/orders/${orderId}/receipt`, undefined, merchant)
    if (found.status === 200) receipt = found.body
  }
  const after = await balanceOf(world.hotel.publicKey())
  if (!receipt) throw new Error('no receipt was produced')
  log(`\nreceipt ${receipt.transactionHash} ledger ${receipt.ledgerSequence}`)
  log(`merchant ${CODE} ${before} -> ${after}`)
  log(`explorer ${receipt.explorerUrl}`)

  const second = await call('POST', `/v1/orders/${orderId}/release`, { variant: 'B' }, merchant)
  log(`second release attempt -> ${second.status} ${JSON.stringify(second.body)}`)

  writeFileSync(
    new URL('../docs/live-demo-evidence.json', import.meta.url),
    `${JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        note: 'Driven through the shipped HTTP API and publish worker. Payer keypairs are generated by this script and stand in for three browser wallets.',
        network: 'TESTNET',
        channel: world.channel.publicKey(),
        merchant: world.hotel.publicKey(),
        asset: { code: CODE, issuer: world.issuer.publicKey() },
        orderId,
        receipt,
        merchantBalanceBefore: before,
        merchantBalanceAfter: after,
        secondReleaseStatus: second.status,
        secondReleaseBody: second.body,
      },
      null,
      2,
    )}\n`,
  )
  log('wrote docs/live-demo-evidence.json')
  worker.stop()
  await app.close()
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('live demo failed:', error.message)
    process.exit(1)
  })
