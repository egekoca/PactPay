import { setTimeout as wait } from 'node:timers/promises'
import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk'

export const horizonUrl = 'https://horizon-testnet.stellar.org'
export const assetCode = 'PPUSD'
export const server = new Horizon.Server(horizonUrl)
export const log = (...parts) => console.log(...parts)

export async function fund(label) {
  const keypair = Keypair.random()
  const response = await fetch(`https://friendbot.stellar.org?addr=${keypair.publicKey()}`)
  if (!response.ok) throw new Error(`friendbot refused ${label}: ${response.status}`)
  log(`  funded ${label} ${keypair.publicKey()}`)
  return keypair
}

export async function send(source, operations, label) {
  const account = await server.loadAccount(source.publicKey())
  const builder = new TransactionBuilder(account, {
    networkPassphrase: Networks.TESTNET,
    fee: '100000',
  }).setTimeout(90)
  for (const operation of operations) builder.addOperation(operation)
  const transaction = builder.build()
  transaction.sign(source)
  const result = await server.submitTransaction(transaction)
  log(`  ${label} -> ${result.hash}`)
}

export async function balanceOf(address, code = assetCode) {
  const account = await server.loadAccount(address)
  const row = account.balances.find((entry) =>
    code === 'XLM' ? entry.asset_type === 'native' : entry.asset_code === code,
  )
  return row ? row.balance : '0'
}

export function signCopy(unsignedXdr, keypair) {
  const copy = TransactionBuilder.fromXDR(unsignedXdr, Networks.TESTNET)
  copy.sign(keypair)
  return copy.toXDR()
}

export async function provisionGroup() {
  log('provisioning Testnet accounts through friendbot')
  const issuer = await fund('issuer')
  const channel = await fund('channel')
  const ege = await fund('ege')
  const emir = await fund('emir')
  const deniz = await fund('deniz')
  const hotel = await fund('hotel')
  const asset = new Asset(assetCode, issuer.publicKey())
  log('opening trustlines and distributing the project test asset')
  for (const [name, keypair] of Object.entries({ ege, emir, deniz, hotel })) {
    await send(keypair, [Operation.changeTrust({ asset, limit: '100000' })], `trustline ${name}`)
  }
  await send(
    issuer,
    [ege, emir, deniz].map((keypair) =>
      Operation.payment({ destination: keypair.publicKey(), asset, amount: '1000' }),
    ),
    `distribute 1000 ${assetCode} each`,
  )
  return { issuer, channel, ege, emir, deniz, hotel, asset }
}

export async function waitForReceipt(call, orderId, merchantCookie) {
  for (let poll = 0; poll < 40; poll += 1) {
    await wait(1500)
    const found = await call('GET', `/v1/orders/${orderId}/receipt`, undefined, merchantCookie)
    if (found.status === 200) return found.body
  }
  throw new Error('no receipt was produced')
}
