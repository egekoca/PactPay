import { StrKey, xdr } from '@stellar/stellar-sdk'
export function journal(meta) {
  const before = meta.txApplyProcessing.v4.txChangesBefore
  const ops = meta.txApplyProcessing.v4.operations
  const changes = [
    ...meta.feeProcessing,
    ...before,
    ...ops.flatMap((o) => o.changes),
    ...meta.txApplyProcessing.v4.txChangesAfter,
    ...meta.postTxApplyFeeProcessing,
  ]
  const out = {}
  for (const c of changes) {
    const obj = (c.created || c.updated)?.data
    if (!obj || !['account', 'trustline', 'trustLine'].includes(obj.type)) continue
    const v = obj.account || obj.trustLine || obj.trustline
    const key = StrKey.encodeEd25519PublicKey(v.accountId.ed25519.value)
    out[key] ??= {}
    const item = out[key]
    if (obj.account) {
      item.seq = String(v.seqNum)
      item.XLM = String(v.balance)
    } else {
      const code = Buffer.from(v.asset.alphaNum4.assetCode.value).toString()
      item[code] = String(v.balance)
    }
  }
  return out
}
export const decodeMeta = (raw) => xdr.TransactionResultMetaV1.fromXDR(raw, 'base64')
export function payments(meta, roles) {
  const books = journal(meta),
    diff = {}
  for (const [role, key] of Object.entries(roles)) if (books[key]) diff[role] = books[key]
  return diff
}
export const status = (meta) => meta.result.result.result.type
export function explain(meta) {
  return meta.result.result.result.results?.map((r) => r.tr?.value?.type ?? r.type) || []
}
