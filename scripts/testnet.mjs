import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk'
import { buildPlans } from '../src/adapters/stellar/plans.ts'
import { assemble, verifyApproval } from '../src/adapters/stellar/signatures.ts'
import {
  assetCode,
  balanceOf,
  horizonUrl,
  log,
  provisionGroup,
  server,
  signCopy,
} from './testnet-kit.mjs'

function configFor(channelSecret) {
  return {
    network: 'TESTNET',
    networkPassphrase: Networks.TESTNET,
    horizonUrl,
    baseFeeStroops: '100000',
    channelAddress: Keypair.fromSecret(channelSecret).publicKey(),
    channelSecret,
  }
}

function approvalsFor(plan, payers, config) {
  const signatures = []
  for (const [role, keypair] of Object.entries(payers)) {
    const verdict = verifyApproval(
      {
        unsignedXdr: plan.unsignedXdr,
        signedXdr: signCopy(plan.unsignedXdr, keypair),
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

const groupPlans = (asset) => [
  {
    variant: 'A',
    legs: [leg('ege', '100', asset), leg('emir', '100', asset), leg('deniz', '100', asset)],
  },
  { variant: 'B', legs: [leg('ege', '150', asset), leg('emir', '150', asset)] },
]

// Both bodies share the channel's next sequence, and B opens one second after A closes.
async function prepareRequest(world, { plans, primarySeconds, backupSeconds, memo }) {
  const { asset, hotel, ege, emir, deniz, channel } = world
  const clock = await ledgerNow()
  return {
    terms: termsFor(asset, hotel.publicKey(), plans),
    addresses: { ege: ege.publicKey(), emir: emir.publicKey(), deniz: deniz.publicKey() },
    channel: channel.publicKey(),
    sequence: await nextSequence(channel.publicKey()),
    windows: {
      primaryStartSeconds: clock - 60,
      primaryEndSeconds: clock + primarySeconds,
      backupStartSeconds: clock + primarySeconds + 1,
      backupEndSeconds: clock + backupSeconds,
    },
    memo,
  }
}

async function scenarioMainPlan(world, config) {
  log('\nscenario 1: three payers fund one booking, then the pair cannot collect again')
  const { hotel, ege, emir, deniz } = world
  const request = await prepareRequest(world, {
    plans: groupPlans(world.asset),
    primarySeconds: 25,
    backupSeconds: 900,
    memo: 'PP-TESTNET-1',
  })
  const built = buildPlans(request, config)
  const planA = built.find((plan) => plan.variant === 'A')
  const planB = built.find((plan) => plan.variant === 'B')
  const before = await balanceOf(hotel.publicKey())
  const settled = await submitAssembled(
    planA,
    approvalsFor(planA, { ege, emir, deniz }, config),
    config,
    'plan A',
  )
  const after = await balanceOf(hotel.publicKey())
  log(`  merchant ${assetCode} ${before} -> ${after}`)
  log('  waiting for the backup window so the refusal is about the sequence, not the clock')
  await waitUntil(request.windows.backupStartSeconds + 3)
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
  const { hotel, ege, emir, deniz } = world
  const request = await prepareRequest(world, {
    plans: groupPlans(world.asset),
    primarySeconds: 20,
    backupSeconds: 600,
    memo: 'PP-TESTNET-2',
  })
  const built = buildPlans(request, config)
  const planA = built.find((plan) => plan.variant === 'A')
  const planB = built.find((plan) => plan.variant === 'B')
  const beforeHotel = await balanceOf(hotel.publicKey())
  const beforeDeniz = await balanceOf(deniz.publicKey())
  log('  plan A is never submitted. waiting for its window to close')
  await waitUntil(request.windows.backupStartSeconds + 3)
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
  const afterHotel = await balanceOf(hotel.publicKey())
  const afterDeniz = await balanceOf(deniz.publicKey())
  log(`  merchant ${assetCode} ${beforeHotel} -> ${afterHotel}`)
  log(`  deniz ${assetCode} ${beforeDeniz} -> ${afterDeniz}`)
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
  const { hotel, ege, emir, deniz } = world
  const request = await prepareRequest(world, {
    plans: groupPlans(world.asset).slice(0, 1),
    primarySeconds: 300,
    backupSeconds: 900,
    memo: 'PP-TESTNET-3',
  })
  const original = buildPlans(request, config)[0]
  const signatures = approvalsFor(original, { ege, emir, deniz }, config)
  const tampered = buildPlans(
    { ...request, terms: { ...request.terms, destination: deniz.publicKey() } },
    config,
  )[0]
  const beforeHotel = await balanceOf(hotel.publicKey())
  const beforeDeniz = await balanceOf(deniz.publicKey())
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
  const afterHotel = await balanceOf(hotel.publicKey())
  const afterDeniz = await balanceOf(deniz.publicKey())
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
  const world = await provisionGroup()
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
    horizon: horizonUrl,
    note: 'Keypairs are generated by this script and stand in for three independent wallets. The asset is a project test asset issued here, not Circle USDC.',
    asset: { code: assetCode, issuer: world.issuer.publicKey() },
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
