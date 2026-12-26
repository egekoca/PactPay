import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { circleUsdcIssuer } from '../../contracts/tokens.ts'
import type { TestMerchant } from '../../contracts/trial.ts'
import type { WalletSigner } from '../../contracts/wallet.ts'
import { horizonUrlFor, passphraseFor } from '../stellar/config.ts'
import { fundTestAccount } from './friendbot.ts'

const testnetPassphrase = passphraseFor('TESTNET', '')

// A throwaway Testnet key behind the interface an extension wallet has. It signs for no other
// network, and the key never leaves this closure.
export function createTestWallet(keypair: Keypair): WalletSigner {
  const address = keypair.publicKey()
  return {
    name: 'Testnet',
    connect: async () => ({
      ok: true,
      value: { address, networkPassphrase: testnetPassphrase },
    }),
    sign: async (unsignedXdr, { networkPassphrase }) => {
      if (networkPassphrase !== testnetPassphrase)
        return { ok: false, error: { kind: 'network', message: 'Testnet only' } }
      const transaction = TransactionBuilder.fromXDR(unsignedXdr, testnetPassphrase)
      transaction.sign(keypair)
      return { ok: true, value: { signedXdr: transaction.toXDR(), signerAddress: address } }
    },
  }
}

// XLM needs nothing more. The trustline lets the same account receive Circle's test USDC as well.
async function acceptUsdc(keypair: Keypair): Promise<boolean> {
  const server = new Horizon.Server(horizonUrlFor('TESTNET') ?? '')
  try {
    const account = await server.loadAccount(keypair.publicKey())
    const transaction = new TransactionBuilder(account, {
      networkPassphrase: testnetPassphrase,
      fee: '100000',
    })
      .addOperation(Operation.changeTrust({ asset: new Asset('USDC', circleUsdcIssuer.TESTNET) }))
      .setTimeout(60)
      .build()
    transaction.sign(keypair)
    await server.submitTransaction(transaction)
    return true
  } catch {
    return false
  }
}

export async function openTestMerchant(): Promise<TestMerchant | undefined> {
  const keypair = Keypair.random()
  const address = keypair.publicKey()
  return (await fundTestAccount(address)) && (await acceptUsdc(keypair))
    ? { address, wallet: createTestWallet(keypair) }
    : undefined
}
