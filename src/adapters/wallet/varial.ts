import { getAddress, isConnected, requestAccess, signTransaction } from '@stellar/varial-sdk'
import type { WalletConnection, WalletResult, WalletSigner } from '../../contracts/wallet.ts'

type SdkError = Readonly<{ error?: Readonly<{ message?: string }> }>

function failureOf(response: SdkError): WalletResult<never> | undefined {
  const message = response.error?.message
  if (!message) return undefined
  const rejected = /reject|denied|declin/i.test(message)
  return { ok: false, error: { kind: rejected ? 'rejected' : 'failed', message } }
}

async function connect(): Promise<WalletResult<WalletConnection>> {
  const present = await isConnected()
  if (!present.isConnected) {
    return { ok: false, error: { kind: 'missing', message: 'Varial extension not detected' } }
  }
  const granted = await requestAccess()
  const refused = failureOf(granted)
  if (refused) return refused
  const current = granted.address ? granted : await getAddress()
  const failed = failureOf(current)
  if (failed) return failed
  if (!current.address) {
    return { ok: false, error: { kind: 'failed', message: 'wallet returned no address' } }
  }
  // The network passphrase is taken from the plan the server hands over, never guessed here.
  return { ok: true, value: { address: current.address, networkPassphrase: '' } }
}

// The page sends an unsigned body and receives only the envelope the user approved in the
// extension. No seed, recovery phrase or other participant's signature passes through here.
export function createVarialSigner(): WalletSigner {
  return {
    name: 'Varial',
    connect,
    sign: async (unsignedXdr, connection) => {
      const signed = await signTransaction(unsignedXdr, {
        networkPassphrase: connection.networkPassphrase,
        address: connection.address,
      })
      const failed = failureOf(signed)
      if (failed) return failed
      if (!signed.signedTxXdr) {
        return { ok: false, error: { kind: 'failed', message: 'wallet returned no envelope' } }
      }
      return {
        ok: true,
        value: { signedXdr: signed.signedTxXdr, signerAddress: signed.signerAddress },
      }
    },
  }
}
