import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import type { TrialBalances, TrialGuest, TrialWallets } from '../../contracts/trial.ts'
import { horizonUrlFor, passphraseFor } from '../stellar/config.ts'
import { toHex } from '../stellar/hex.ts'
import { fundTestAccount } from './friendbot.ts'
import { createTestWallet } from './testWallet.ts'

const passphrase = passphraseFor('TESTNET', '')
const assetCode = 'PPUSD'
const guestAmount = '1000'

type Keys = Readonly<{ issuer: Keypair; merchant: Keypair } & Record<TrialGuest, Keypair>>

function setupOperations(keys: Keys, asset: Asset, channel: string) {
  const guests = [keys.ege, keys.emir, keys.deniz]
  const holders = [keys.merchant, ...guests]
  const addresses = [channel, ...holders.map((holder) => holder.publicKey())]
  return [
    ...addresses.map((destination) =>
      Operation.createAccount({ destination, startingBalance: '20' }),
    ),
    ...holders.map((holder) => Operation.changeTrust({ asset, source: holder.publicKey() })),
    ...guests.map((guest) =>
      Operation.payment({ destination: guest.publicKey(), asset, amount: guestAmount }),
    ),
  ]
}

async function accountExists(server: Horizon.Server, address: string): Promise<boolean> {
  try {
    await server.loadAccount(address)
    return true
  } catch {
    return false
  }
}

// One transaction opens every account, trustline and balance, so a trial is either complete or
// absent. A lost response is settled by reading the ledger instead of sending again.
async function prepare(server: Horizon.Server, keys: Keys, asset: Asset, channel: string) {
  const issuer = keys.issuer.publicKey()
  if (!(await fundTestAccount(issuer))) return 'unavailable' as const
  try {
    const account = await server.loadAccount(issuer)
    const builder = new TransactionBuilder(account, {
      networkPassphrase: passphrase,
      fee: '100000',
    }).setTimeout(60)
    for (const operation of setupOperations(keys, asset, channel)) builder.addOperation(operation)
    const transaction = builder.build()
    transaction.sign(keys.issuer, keys.merchant, keys.ege, keys.emir, keys.deniz)
    await server.submitTransaction(transaction, { skipMemoRequiredCheck: true })
    return 'ready' as const
  } catch {
    return (await accountExists(server, channel)) ? ('ready' as const) : ('unavailable' as const)
  }
}

async function assetBalance(server: Horizon.Server, address: string, issuer: string) {
  const account = await server.loadAccount(address)
  const row = account.balances.find(
    (entry) => 'asset_issuer' in entry && entry.asset_issuer === issuer,
  )
  return row?.balance ?? '0'
}

async function readBalances(
  server: Horizon.Server,
  keys: Keys,
): Promise<TrialBalances | undefined> {
  const read = (holder: Keypair) =>
    assetBalance(server, holder.publicKey(), keys.issuer.publicKey())
  try {
    const [merchant, ege, emir, deniz] = await Promise.all([
      read(keys.merchant),
      read(keys.ege),
      read(keys.emir),
      read(keys.deniz),
    ])
    return { merchant, ege, emir, deniz }
  } catch {
    return undefined
  }
}

export function createTrialWallets(): TrialWallets {
  const server = new Horizon.Server(horizonUrlFor('TESTNET') ?? '')
  const keys: Keys = {
    issuer: Keypair.random(),
    merchant: Keypair.random(),
    ege: Keypair.random(),
    emir: Keypair.random(),
    deniz: Keypair.random(),
  }
  const asset = new Asset(assetCode, keys.issuer.publicKey())
  return {
    issuer: keys.issuer.publicKey(),
    merchant: keys.merchant.publicKey(),
    guests: {
      ege: keys.ege.publicKey(),
      emir: keys.emir.publicKey(),
      deniz: keys.deniz.publicKey(),
    },
    prepare: (channel) => prepare(server, keys, asset, channel),
    sign: (guest, unsignedXdr, expectedHash) => {
      const transaction = TransactionBuilder.fromXDR(unsignedXdr, passphrase)
      // The body must be the one shown on screen, exactly as an extension wallet would check.
      if (toHex(transaction.hash()) !== expectedHash) return undefined
      transaction.sign(keys[guest])
      return transaction.toXDR()
    },
    merchantWallet: createTestWallet(keys.merchant),
    balances: () => readBalances(server, keys),
  }
}
