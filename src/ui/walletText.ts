import type { WalletFailure } from '../contracts/wallet.ts'
import type { Phrases } from './copy.ts'

export function walletText({ kind, message }: WalletFailure, phrases: Phrases): string {
  if (kind === 'missing') return phrases.noWallet
  return kind === 'rejected' ? phrases.rejected : message
}
