export type StellarNetwork = 'TESTNET' | 'PUBLIC' | 'LOCAL'
export type AssetRef = Readonly<{
  network: StellarNetwork
  code: string
  issuer: string | undefined
}>

const assetCode = /^[A-Za-z0-9]{1,12}$/
const accountId = /^G[A-Z2-7]{55}$/

export function isAccountId(value: string): boolean {
  return accountId.test(value)
}

export function isNativeAsset(asset: AssetRef): boolean {
  return asset.code === 'XLM' && asset.issuer === undefined
}

export function isWellFormedAsset(asset: AssetRef): boolean {
  if (!assetCode.test(asset.code)) return false
  if (isNativeAsset(asset)) return true
  return asset.issuer !== undefined && isAccountId(asset.issuer)
}

// An asset code alone is ambiguous: two issuers may publish the same four letters.
export function sameAsset(left: AssetRef, right: AssetRef): boolean {
  return left.network === right.network && left.code === right.code && left.issuer === right.issuer
}

export function assetLabel(asset: AssetRef): string {
  return isNativeAsset(asset) ? 'XLM' : `${asset.code}:${asset.issuer ?? 'unknown'}`
}
