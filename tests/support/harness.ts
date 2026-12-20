import { readFileSync } from 'node:fs'
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import { memorySql, type Sql } from '../../src/adapters/store/sql.ts'
import { createStore } from '../../src/adapters/store/store.ts'
import { systemIds } from '../../src/adapters/system/ids.ts'
import type { Services } from '../../src/application/ports.ts'
import type { OrderTerms, PlanVariant } from '../../src/domain/terms.ts'
import { createFakeNetwork, type FakeNetwork } from './fakeNetwork.ts'

export type Harness = Readonly<{
  services: Services
  network: FakeNetwork
  sql: Sql
  wallets: Readonly<Record<string, Keypair>>
  terms: OrderTerms
  merchantId: string
  events: readonly string[]
  signAs: (participantId: string, unsignedXdr: string) => string
  close: () => Promise<void>
}>

const merchantId = '00000000-0000-4000-a000-000000000001'

export async function createHarness(): Promise<Harness> {
  const sql = memorySql()
  await sql.exec(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'))
  const network = createFakeNetwork()
  const events: string[] = []
  const wallets: Record<string, Keypair> = {
    ege: Keypair.random(),
    emir: Keypair.random(),
    deniz: Keypair.random(),
  }
  const merchantAccount = Keypair.random()
  const issuer = Keypair.random()
  const asset = { network: 'TESTNET' as const, code: 'PPUSD', issuer: issuer.publicKey() }
  const direct = (payerId: string, targetAmount: string) => ({
    payerId,
    sourceAsset: asset,
    sourceMaxAmount: undefined,
    targetAmount,
  })
  const terms: OrderTerms = {
    destination: merchantAccount.publicKey(),
    targetAsset: asset,
    targetTotalAmount: '300',
    plans: [
      { variant: 'A', legs: [direct('ege', '100'), direct('emir', '100'), direct('deniz', '100')] },
      { variant: 'B', legs: [direct('ege', '150'), direct('emir', '150')] },
    ],
  }
  const services: Services = {
    policy: { quoteToleranceBps: 300, quoteHoldSeconds: 120 },
    clock: { nowSeconds: () => network.nowSeconds() },
    ids: systemIds,
    ledger: network.ledger,
    store: createStore(sql),
    notifier: { publish: (orderId, version) => events.push(`${orderId}:${version}`) },
  }
  return {
    services,
    network,
    sql,
    wallets,
    terms,
    merchantId,
    events,
    signAs: (participantId, unsignedXdr) => {
      const keypair = wallets[participantId]
      if (!keypair) throw new Error(`no wallet for ${participantId}`)
      const copy = TransactionBuilder.fromXDR(unsignedXdr, network.config.networkPassphrase)
      copy.sign(keypair)
      return copy.toXDR()
    },
    close: () => sql.close(),
  }
}

export function participantsOf(terms: OrderTerms): readonly string[] {
  return [...new Set(terms.plans.flatMap((plan) => plan.legs.map((leg) => leg.payerId)))]
}

export function planXdr(
  plans: readonly Readonly<{ variant: PlanVariant; unsignedXdr: string }>[],
  variant: PlanVariant,
): string {
  const found = plans.find((plan) => plan.variant === variant)
  if (!found) throw new Error(`plan ${variant} is missing`)
  return found.unsignedXdr
}
