import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk'
import type { TestMerchant } from '../../contracts/trial.ts'
import type { WalletSigner } from '../../contracts/wallet.ts'
import { passphraseFor } from '../stellar/config.ts'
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

export async function openTestMerchant(): Promise<TestMerchant | undefined> {
  const keypair = Keypair.random()
  const address = keypair.publicKey()
  return (await fundTestAccount(address))
    ? { address, wallet: createTestWallet(keypair) }
    : undefined
}
