export const criteria = [
  ['W1', 8, 'Reproducible installation and documented demo from a clean checkout'],
  ['W2', 10, 'Independent wallet flow with verifiable Stellar network receipt'],
  ['W3', 7, 'Plan B consent, expiry, failure and duplicate handling in the product'],
  ['W4', 5, 'Recovery, usable mobile screens and merchant receipt'],
  ['I1', 8, 'A and B are separate, independently authorized transaction bodies'],
  ['I2', 7, 'One channel and sequence with exclusive windows and negative proof'],
  ['I3', 6, 'Multiple payment sources reach a fixed merchant total under caps'],
  ['I4', 4, 'Comparison against actual alternatives with explicit tradeoffs'],
  ['M1', 6, 'Defined buyer, payer and the exact moment a booking fails'],
  ['M2', 7, 'Dated, consented merchant validation with disconfirming evidence'],
  ['M3', 7, 'Observed three-person task, completion time and failure reasons'],
  ['M4', 5, 'Cost, refund, availability and adoption constraints'],
  ['C1', 4, 'Boundaries, readable code and reviewable changes'],
  ['C2', 4, 'Exact units, immutable terms and verified signer roles'],
  ['C3', 4, 'State transitions, persistent idempotency and recovery'],
  ['C4', 4, 'Positive, negative and concurrency tests on appropriate systems'],
  ['C5', 4, 'Reproducible CI, safe configuration, documentation and provenance'],
]
export const limits = { W: 30, I: 25, M: 25, C: 20 }

function validateEntry(row, maximum) {
  if (!Number.isInteger(row.points) || row.points < 0 || row.points > maximum)
    throw new Error('Out of range')
  if (typeof row.evidence !== 'string' || !row.evidence.trim())
    throw new Error('Missing evidence or explanation')
}

export function score(records) {
  const points = { W: 0, I: 0, M: 0, C: 0 }
  const open = []
  const byId = new Map(criteria.map(([id, maximum]) => [id, maximum]))
  if (!records || Array.isArray(records) || typeof records !== 'object')
    throw new Error('Expected a record')
  for (const id of Object.keys(records)) {
    if (!byId.has(id)) throw new Error('Unknown criterion')
  }
  for (const [id, maximum] of byId) {
    const entry = records[id]
    if (entry?.points == null) {
      open.push(id)
      continue
    }
    validateEntry(entry, maximum)
    points[id[0]] += entry.points
  }
  const total = open.length ? null : Object.values(points).reduce((sum, n) => sum + n, 0)
  return { points, open, total }
}
