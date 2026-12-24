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
import { buildPlans } from '../src/adapters/stellar/plans.ts'
import { assemble, verifyApproval } from '../src/adapters/stellar/signatures.ts'

const HORIZON = 'https://horizon-testnet.stellar.org'
const FRIENDBOT = 'https://friendbot.stellar.org'
const CODE = 'PPUSD'
const server = new Horizon.Server(HORIZON)
const log = (...parts) => console.log(...parts)

function configFor(channelSecret) {
  return {
    network: 'TESTNET',
    networkPassphrase: Networks.TESTNET,
    horizonUrl: HORIZON,
    explorerBase: '',
    baseFeeStroops: '100000',
    channelAddress: Keypair.fromSecret(channelSecret).publicKey(),
    channelSecret,
  }
}

async function fund(label) {
  const keypair = Keypair.random()
  const response = await fetch(`${FRIENDBOT}?addr=${keypair.publicKey()}`)
  if (!response.ok) throw new Error(`friendbot refused ${label}: ${response.status}`)
  log(`funded ${label} ${keypair.publicKey()}`)
  return keypair
}

async function send(sourceKeypair, operations, memo) {
  const account = await server.loadAccount(sourceKeypair.publicKey())
  const builder = new TransactionBuilder(account, {
    networkPassphrase: Networks.TESTNET,
    fee: '100000',
  }).setTimeout(90)
  for (const operation of operations) builder.addOperation(operation)
  const transaction = builder.build()
  transaction.sign(sourceKeypair)
  const result = await server.submitTransaction(transaction)
  log(`  ${memo} -> ${result.hash}`)
  return result
}

async function balanceOf(address, code) {
  const account = await server.loadAccount(address)
  const row = account.balances.find((entry) =>
    code === 'XLM' ? entry.asset_type === 'native' : entry.asset_code === code,
  )
  return row ? row.balance : '0'
}

function approvalsFor(plan, payers, config) {
  const signatures = []
  for (const [role, keypair] of Object.entries(payers)) {
    const copy = TransactionBuilder.fromXDR(plan.unsignedXdr, config.networkPassphrase)
    copy.sign(keypair)
    const verdict = verifyApproval(
      {
        unsignedXdr: plan.unsignedXdr,
        signedXdr: copy.toXDR(),
        expectedBodyHash: plan.bodyHash,
        signerAddress: keypair.publicKey(),
      },
      config,
    )
    if (!verdict.ok) throw new Error(`${role} signature rejected: ${verdict.reason}`)
    signatures.push(verdict.signatureBase64)
  }
  return signatures
}

async function submitAssembled(plan, signatures, config, label) {
  const signedXdr = assemble(plan.unsignedXdr, signatures, 'testnet-script', config)
  const transaction = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase)
  try {
    const result = await server.submitTransaction(transaction)
    log(`  ${label} included ${result.hash} ledger ${result.ledger}`)
    return { ok: true, hash: result.hash, ledger: result.ledger }
  } catch (error) {
    const codes = error?.response?.data?.extras?.result_codes
    log(`  ${label} refused ${JSON.stringify(codes)}`)
    return { ok: false, codes }
  }
}

async function waitUntil(seconds) {
  let remaining = seconds - (await ledgerNow())
  while (remaining > 0) {
    await wait(Math.min(remaining, 10) * 1000)
    remaining = seconds - (await ledgerNow())
  }
}

async function ledgerNow() {
  const page = await server.ledgers().order('desc').limit(1).call()
  return Math.floor(new Date(page.records[0].closed_at).getTime() / 1000)
}

async function nextSequence(address) {
  const account = await server.loadAccount(address)
  return (BigInt(account.sequenceNumber()) + 1n).toString()
}

function termsFor(asset, destination, plans) {
  return {
    destination,
    targetAsset: { network: 'TESTNET', code: asset.code, issuer: asset.issuer },
    targetTotalAmount: '300',
    plans,
  }
}

const leg = (payerId, amount, asset) => ({
  payerId,
  sourceAsset: { network: 'TESTNET', code: asset.code, issuer: asset.issuer },
  sourceMaxAmount: undefined,
  targetAmount: amount,
})

async function provision() {
  log('provisioning Testnet accounts through friendbot')
  const issuer = await fund('issuer')
  const channel = await fund('channel')
  const ege = await fund('ege')
  const emir = await fund('emir')
  const deniz = await fund('deniz')
  const hotel = await fund('hotel')
  const asset = new Asset(CODE, issuer.publicKey())
  log('opening trustlines and distributing the project test asset')
  for (const [name, keypair] of Object.entries({ ege, emir, deniz, hotel })) {
    await send(keypair, [Operation.changeTrust({ asset, limit: '100000' })], `trustline ${name}`)
  }
  await send(
    issuer,
    [ege, emir, deniz].map((keypair) =>
      Operation.payment({ destination: keypair.publicKey(), asset, amount: '1000' }),
    ),
    'distribute 1000 each',
  )
  return { issuer, channel, ege, emir, deniz, hotel, asset }
}

async function scenarioMainPlan(world, config) {
  log('\nscenario 1: three payers fund one booking, then the pair cannot collect again')
  const { asset, hotel, ege, emir, deniz, channel } = world
  const clock = await ledgerNow()
  const terms = termsFor(asset, hotel.publicKey(), [
    {
      variant: 'A',
      legs: [leg('ege', '100', asset), leg('emir', '100', asset), leg('deniz', '100', asset)],
    },
    { variant: 'B', legs: [leg('ege', '150', asset), leg('emir', '150', asset)] },
  ])
  const windows = {
    primaryStartSeconds: clock - 60,
    primaryEndSeconds: clock + 25,
    backupStartSeconds: clock + 26,
    backupEndSeconds: clock + 900,
  }
  const built = buildPlans(
    {
      terms,
      addresses: { ege: ege.publicKey(), emir: emir.publicKey(), deniz: deniz.publicKey() },
      channel: channel.publicKey(),
      sequence: await nextSequence(channel.publicKey()),
      windows,
      memo: 'PP-TESTNET-1',
    },
    config,
  )
  const planA = built.find((plan) => plan.variant === 'A')
  const planB = built.find((plan) => plan.variant === 'B')
  const before = await balanceOf(hotel.publicKey(), CODE)
  const settled = await submitAssembled(
    planA,
    approvalsFor(planA, { ege, emir, deniz }, config),
    config,
    'plan A',
  )
  const after = await balanceOf(hotel.publicKey(), CODE)
  log(`  merchant ${CODE} ${before} -> ${after}`)
  log('  waiting for the backup window so the refusal is about the sequence, not the clock')
  await waitUntil(windows.backupStartSeconds + 3)
  const second = await submitAssembled(
    planB,
    approvalsFor(planB, { ege, emir }, config),
    config,
    'plan B on the consumed sequence',
  )
  return {
    name: 'A settles, B on the same sequence is refused',
    planABodyHash: planA.bodyHash,
    planBBodyHash: planB.bodyHash,
    settledHash: settled.hash,
    settledLedger: settled.ledger,
    merchantBefore: before,
    merchantAfter: after,
    secondAttempt: second.ok ? 'UNEXPECTED SUCCESS' : second.codes?.transaction,
  }
}

async function scenarioBackupPlan(world, config) {
  log('\nscenario 2: the main plan expires unused and the backup pair settles alone')
  const { asset, hotel, ege, emir, deniz, channel } = world
  const clock = await ledgerNow()
  const terms = termsFor(asset, hotel.publicKey(), [
    {
      variant: 'A',
      legs: [leg('ege', '100', asset), leg('emir', '100', asset), leg('deniz', '100', asset)],
    },
    { variant: 'B', legs: [leg('ege', '150', asset), leg('emir', '150', asset)] },
  ])
  const windows = {
    primaryStartSeconds: clock - 60,
    primaryEndSeconds: clock + 20,
    backupStartSeconds: clock + 21,
    backupEndSeconds: clock + 600,
  }
  const built = buildPlans(
    {
      terms,
      addresses: { ege: ege.publicKey(), emir: emir.publicKey(), deniz: deniz.publicKey() },
      channel: channel.publicKey(),
      sequence: await nextSequence(channel.publicKey()),
      windows,
      memo: 'PP-TESTNET-2',
    },
    config,
  )
  const planA = built.find((plan) => plan.variant === 'A')
  const planB = built.find((plan) => plan.variant === 'B')
  const beforeHotel = await balanceOf(hotel.publicKey(), CODE)
  const beforeDeniz = await balanceOf(deniz.publicKey(), CODE)
  log('  plan A is never submitted. waiting for its window to close')
  await waitUntil(windows.backupStartSeconds + 3)
  const expired = await submitAssembled(
    planA,
    approvalsFor(planA, { ege, emir, deniz }, config),
    config,
    'expired plan A',
  )
  const settled = await submitAssembled(
    planB,
    approvalsFor(planB, { ege, emir }, config),
    config,
    'plan B',
  )
  const afterHotel = await balanceOf(hotel.publicKey(), CODE)
  const afterDeniz = await balanceOf(deniz.publicKey(), CODE)
  log(`  merchant ${CODE} ${beforeHotel} -> ${afterHotel}`)
  log(`  deniz ${CODE} ${beforeDeniz} -> ${afterDeniz}`)
  return {
    name: 'A expires unused, B settles with two payers, the third is untouched',
    planABodyHash: planA.bodyHash,
    planBBodyHash: planB.bodyHash,
    expiredAttempt: expired.ok ? 'UNEXPECTED SUCCESS' : expired.codes?.transaction,
    settledHash: settled.hash,
    settledLedger: settled.ledger,
    merchantBefore: beforeHotel,
    merchantAfter: afterHotel,
    thirdPayerBefore: beforeDeniz,
    thirdPayerAfter: afterDeniz,
  }
}

async function scenarioWrongDestination(world, config) {
  log('\nscenario 3: editing the recipient invalidates every collected signature')
  const { asset, hotel, ege, emir, deniz, channel } = world
  const clock = await ledgerNow()
  const honest = termsFor(asset, hotel.publicKey(), [
    {
      variant: 'A',
      legs: [leg('ege', '100', asset), leg('emir', '100', asset), leg('deniz', '100', asset)],
    },
  ])
  const windows = {
    primaryStartSeconds: clock - 60,
    primaryEndSeconds: clock + 300,
    backupStartSeconds: clock + 301,
    backupEndSeconds: clock + 900,
  }
  const sequence = await nextSequence(channel.publicKey())
  const addresses = { ege: ege.publicKey(), emir: emir.publicKey(), deniz: deniz.publicKey() }
  const request = {
    terms: honest,
    addresses,
    channel: channel.publicKey(),
    sequence,
    windows,
    memo: 'PP-TESTNET-3',
  }
  const original = buildPlans(request, config)[0]
  const signatures = approvalsFor(original, { ege, emir, deniz }, config)
  const tampered = buildPlans(
    { ...request, terms: { ...honest, destination: deniz.publicKey() } },
    config,
  )[0]
  const beforeHotel = await balanceOf(hotel.publicKey(), CODE)
  const beforeDeniz = await balanceOf(deniz.publicKey(), CODE)
  const verdict = verifyApproval(
    {
      unsignedXdr: tampered.unsignedXdr,
      signedXdr: assemble(original.unsignedXdr, signatures, 'testnet-script', config),
      expectedBodyHash: tampered.bodyHash,
      signerAddress: ege.publicKey(),
    },
    config,
  )
  const rejected = await submitAssembled(tampered, signatures, config, 'tampered recipient')
  const afterHotel = await balanceOf(hotel.publicKey(), CODE)
  const afterDeniz = await balanceOf(deniz.publicKey(), CODE)
  log(`  server side verdict: ${verdict.ok ? 'accepted' : verdict.reason}`)
  log(
    `  merchant ${beforeHotel} -> ${afterHotel}, redirected target ${beforeDeniz} -> ${afterDeniz}`,
  )
  return {
    name: 'A redirected payment is refused before and at the network, and moves nothing',
    originalBodyHash: original.bodyHash,
    tamperedBodyHash: tampered.bodyHash,
    serverVerdict: verdict.ok ? 'UNEXPECTED ACCEPT' : verdict.reason,
    networkResult: rejected.ok ? 'UNEXPECTED SUCCESS' : rejected.codes?.transaction,
    networkOperations: rejected.codes?.operations,
    merchantBefore: beforeHotel,
    merchantAfter: afterHotel,
    redirectedTargetBefore: beforeDeniz,
    redirectedTargetAfter: afterDeniz,
  }
}

async function main() {
  const world = await provision()
  const config = configFor(world.channel.secret())
  const scenarios = [
    await scenarioMainPlan(world, config),
    await scenarioBackupPlan(world, config),
    await scenarioWrongDestination(world, config),
  ]
  const evidence = {
    recordedAt: new Date().toISOString(),
    network: 'TESTNET',
    networkPassphrase: Networks.TESTNET,
    horizon: HORIZON,
    note: 'Keypairs are generated by this script and stand in for three independent wallets. The asset is a project test asset issued here, not Circle USDC.',
    asset: { code: CODE, issuer: world.issuer.publicKey() },
    accounts: {
      channel: world.channel.publicKey(),
      merchant: world.hotel.publicKey(),
      ege: world.ege.publicKey(),
      emir: world.emir.publicKey(),
      deniz: world.deniz.publicKey(),
    },
    scenarios,
  }
  writeFileSync(
    new URL('../docs/testnet-evidence.json', import.meta.url),
    `${JSON.stringify(evidence, null, 2)}\n`,
  )
  log('\nwrote docs/testnet-evidence.json')
  for (const scenario of scenarios) log(`- ${scenario.name}`)
}

main().catch((error) => {
  console.error('testnet run failed:', error.message)
  process.exitCode = 1
})
