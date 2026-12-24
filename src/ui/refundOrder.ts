import type { OrderView } from '../contracts/view.ts'
import type { WalletSigner } from '../contracts/wallet.ts'
import type { Api } from './api.ts'
import type { Phrases } from './copy.ts'
import { failureText } from './failureText.ts'
import { walletText } from './walletText.ts'

export type RefundRequest = Readonly<{
  api: Api
  wallet: WalletSigner
  order: OrderView
  phrases: Phrases
}>

// Returns an empty text on success, or the sentence that explains why no refund was sent.
export async function refundOrder({ api, wallet, order, phrases }: RefundRequest): Promise<string> {
  const opened = await wallet.connect()
  if (!opened.ok) return walletText(opened.error, phrases)
  const { address } = opened.value
  // Only the account that received the payment can return it.
  if (address !== order.destination) return phrases.wrongMerchantWallet
  const offer = await api.offerRefund(order.id)
  if (!offer.ok) return failureText(offer.error, phrases)
  const { unsignedXdr, networkPassphrase } = offer.value
  const signed = await wallet.sign(unsignedXdr, { address, networkPassphrase })
  if (!signed.ok) return walletText(signed.error, phrases)
  const sent = await api.submitRefund(order.id, signed.value.signedXdr)
  return sent.ok ? '' : failureText(sent.error, phrases)
}
