import { Keypair, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk'
import type { ApprovalProbe, ApprovalVerdict, RefundVerdict } from '../../application/ports.ts'
import type { Credit } from '../../domain/receipt.ts'
import { channelSigner } from './channels.ts'
import type { StellarConfig } from './config.ts'
import { signatureBytes, toHex } from './hex.ts'
import { fromAsset } from './plans.ts'

function decode(envelopeXdr: string, config: StellarConfig) {
  const transaction = TransactionBuilder.fromXDR(envelopeXdr, config.networkPassphrase)
  if ('innerTransaction' in transaction) throw new Error('FEE_BUMP_NOT_ACCEPTED')
  return transaction
}

export function bodyHashOf(unsignedXdr: string, config: StellarConfig): string {
  return toHex(decode(unsignedXdr, config).hash())
}

function signatureOf(transaction: ReturnType<typeof decode>, address: string) {
  const keypair = Keypair.fromPublicKey(address)
  const message = Buffer.from(transaction.hash())
  return transaction.signatures.find((entry) => {
    const bytes = signatureBytes(entry.signature)
    return bytes !== undefined && keypair.verify(message, bytes)
  })
}

// Reads what a signed refund would really do. Anything beyond plain payments out of the merchant
// account is refused before it can be broadcast.
export function verifyRefund(
  signedXdr: string,
  merchant: string,
  config: StellarConfig,
): RefundVerdict {
  let signed: ReturnType<typeof decode>
  try {
    signed = decode(signedXdr, config)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  const credits: Credit[] = []
  for (const operation of signed.operations) {
    const source = operation.source ?? signed.source
    if (operation.type !== 'payment' || source !== merchant)
      return { ok: false, reason: 'not_a_refund' }
    const { destination, amount } = operation
    credits.push({ destination, amount, asset: fromAsset(operation.asset, config.network) })
  }
  if (signed.source !== merchant) return { ok: false, reason: 'not_a_refund' }
  if (!signatureOf(signed, merchant)) return { ok: false, reason: 'bad_signature' }
  return { ok: true, bodyHash: toHex(signed.hash()), credits }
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
  if (!StrKey.isValidEd25519PublicKey(probe.signerAddress))
    return { ok: false, reason: 'malformed' }
  const match = signatureOf(signed, probe.signerAddress)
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
