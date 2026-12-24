import { Keypair, TransactionBuilder, xdr } from '@stellar/stellar-sdk'
import type { ApprovalProbe, ApprovalVerdict } from '../../application/ports.ts'
import { channelSigner } from './channels.ts'
import type { StellarConfig } from './config.ts'
import { signatureBytes, toHex } from './hex.ts'

function decode(envelopeXdr: string, config: StellarConfig) {
  const transaction = TransactionBuilder.fromXDR(envelopeXdr, config.networkPassphrase)
  if ('innerTransaction' in transaction) throw new Error('FEE_BUMP_NOT_ACCEPTED')
  return transaction
}

export function bodyHashOf(unsignedXdr: string, config: StellarConfig): string {
  return toHex(decode(unsignedXdr, config).hash())
}

export function verifyApproval(probe: ApprovalProbe, config: StellarConfig): ApprovalVerdict {
  let signed: ReturnType<typeof decode>
  try {
    signed = decode(probe.signedXdr, config)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  // The signature is accepted only for the exact body the server froze for this plan.
  if (toHex(signed.hash()) !== probe.expectedBodyHash) return { ok: false, reason: 'body_mismatch' }
  let keypair: Keypair
  try {
    keypair = Keypair.fromPublicKey(probe.signerAddress)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  const message = Buffer.from(signed.hash())
  const match = signed.signatures.find((entry) => {
    const bytes = signatureBytes(entry.signature)
    return bytes !== undefined && keypair.verify(message, bytes)
  })
  if (!match) return { ok: false, reason: 'bad_signature' }
  return { ok: true, signatureBase64: match.toXDR('base64') }
}

export function assemble(
  unsignedXdr: string,
  signatures: readonly string[],
  orderId: string,
  config: StellarConfig,
): string {
  const transaction = decode(unsignedXdr, config)
  for (const entry of signatures) {
    transaction.signatures.push(xdr.DecoratedSignature.fromXDR(entry, 'base64'))
  }
  // The fee channel signs last, after every payer signature is already attached.
  transaction.sign(channelSigner(transaction.source, orderId, config))
  return transaction.toXDR()
}
