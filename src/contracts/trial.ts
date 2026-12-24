import type { WalletSigner } from './wallet.ts'

export const trialGuests = ['ege', 'emir', 'deniz'] as const
export type TrialGuest = (typeof trialGuests)[number]
export type TrialBalances = Readonly<Record<TrialGuest | 'merchant', string>>

// Throwaway Testnet accounts that live only in this browser tab. They never hold real value.
export type TrialWallets = Readonly<{
  issuer: string
  merchant: string
  guests: Readonly<Record<TrialGuest, string>>
  prepare: (channel: string) => Promise<'ready' | 'unavailable'>
  sign: (guest: TrialGuest, unsignedXdr: string, expectedHash: string) => string | undefined
  merchantWallet: WalletSigner
  balances: () => Promise<TrialBalances | undefined>
}>
export type OpenTrialWallets = () => Promise<TrialWallets>
// A funded Testnet account that can receive a payment and sign its refund from this tab.
export type TestMerchant = Readonly<{ address: string; wallet: WalletSigner }>
export type OpenTestMerchant = () => Promise<TestMerchant | undefined>
export type FundTestAccount = (address: string) => Promise<boolean>
