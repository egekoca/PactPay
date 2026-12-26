import type { OrderView } from './view.ts'

// Circle's own USDC issuers on Stellar. Anyone can issue an asset called USDC, so the code alone
// never earns the USDC logo.
export const circleUsdcIssuer = {
  TESTNET: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  PUBLIC: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
} as const

export type KnownToken = 'xlm' | 'usdc'

export function knownToken(
  assetLabel: string,
  network: OrderView['network'],
): KnownToken | undefined {
  if (assetLabel === 'XLM') return 'xlm'
  if (network === 'LOCAL') return undefined
  return assetLabel === `USDC:${circleUsdcIssuer[network]}` ? 'usdc' : undefined
}
