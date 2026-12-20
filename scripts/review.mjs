import { readFileSync } from 'node:fs'
import { criteria, score } from './rubric.mjs'

const file = process.argv[2] ?? 'docs/review.json'
const entries = JSON.parse(readFileSync(file, 'utf8'))
const result = score(entries)
console.log('PactPay internal worksheet. No judge or AI score is inferred.')
for (const [id, maximum, description] of criteria) {
  const points = entries[id]?.points ?? 'open'
  console.log(id, points, '/', maximum, description)
}
if (result.total === null) {
  console.log('Unreviewed items', result.open.length, 'of', criteria.length)
} else {
  console.log('Team assessment', result.points, result.total, '/ 100')
}
