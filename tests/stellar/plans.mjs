import { Account, Asset, Keypair, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
export const network = 'PactPay isolated demo network - local only - protocol lab v1'

export const assets = (a) => ({
  usd: new Asset('DUSD', a.issuer),
  eur: new Asset('DEUR', a.issuer),
  xlm: Asset.native(),
})
export const tx = (account, seq, ops, minTime, maxTime, id) => {
  const tb = new TransactionBuilder(new Account(account, String(seq)), {
    networkPassphrase: network,
    fee: '1000',
    timebounds: { minTime: String(minTime), maxTime: String(maxTime) },
  })
  for (const op of ops) tb.addOperation(op)
  return tb.addMemo(Memo.text(id)).build()
}
export function plans(a, seq, clock, id, cap = '64') {
  const { usd, eur, xlm } = assets(a)
  const send = (who, amt) =>
    Operation.payment({ source: a[who], destination: a.hotel, asset: usd, amount: String(amt) })
  const path = (who, from, limit, receive) =>
    Operation.pathPaymentStrictReceive({
      source: a[who],
      destination: a.hotel,
      sendAsset: from,
      sendMax: String(limit),
      destAsset: usd,
      destAmount: String(receive),
      path: [],
    })
  const cutoff = clock + 5
  const main = tx(
    a.channel,
    seq,
    [send('A', 100), path('B', xlm, '51', '100'), send('C', 30), path('C', eur, cap, 70)],
    0,
    cutoff,
    id,
  )
  const fallback = tx(
    a.channel,
    seq,
    [send('A', 150), path('B', xlm, '76', '150')],
    cutoff + 1,
    cutoff + 70,
    id,
  )
  return { main, fallback, cutoff }
}
export const decode = (b) => TransactionBuilder.fromXDR(b, network)
export const signedBy = (tx, address) =>
  tx.signatures.some((sig) => Keypair.fromPublicKey(address).verify(tx.hash(), sig.signature.value))
export const payers = (tx) => [
  ...new Set([tx.source, ...tx.operations.map((op) => op.source ?? tx.source)]),
]
export const approved = (tx) =>
  payers(tx).every((k) => signedBy(tx, k)) && tx.signatures.length === payers(tx).length
export function matches(unsigned, request) {
  return Buffer.from(unsigned.hash()).equals(Buffer.from(request.hash()))
}
export function guardQuote(amount, reference, thresholdBps = 300) {
  const toUnits = (v) => {
    if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,7})?$/.test(String(v))) throw Error('Invalid amount')
    const [a, b = ''] = String(v).split('.')
    return BigInt(a) * 10000000n + BigInt(b.padEnd(7, '0'))
  }
  const value = toUnits(amount),
    ref = toUnits(reference)
  if (
    ref <= 0n ||
    value <= 0n ||
    !Number.isInteger(thresholdBps) ||
    thresholdBps < 0 ||
    thresholdBps >= 10000
  )
    return false
  const diff = value > ref ? value - ref : ref - value
  return diff * 10000n <= BigInt(thresholdBps) * ref
}
