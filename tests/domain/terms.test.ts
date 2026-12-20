import assert from 'node:assert/strict'
import test from 'node:test'
import type { AssetRef } from '../../src/domain/asset.ts'
import { assetLabel, isWellFormedAsset, sameAsset } from '../../src/domain/asset.ts'
import { checkTerms, type OrderTerms, payerShare, planOf } from '../../src/domain/terms.ts'

const issuer = 'GDUKMGUGDZQK6YHYA5Z6AY2G4XDSZPSZ3SW5UN3ARVMO6QSRDWP5YLEX'
const merchant = 'GBOCJWHIBXAADAWF62W7H2UIAS7EXV4MRL6674P5I2EFHQ47YOV6JWFW'
const usd: AssetRef = { network: 'TESTNET', code: 'PPUSD', issuer }
const xlm: AssetRef = { network: 'TESTNET', code: 'XLM', issuer: undefined }

const direct = (payerId: string, targetAmount: string) => ({
  payerId,
  sourceAsset: usd,
  sourceMaxAmount: undefined,
  targetAmount,
})
const converted = (payerId: string, sourceMaxAmount: string, targetAmount: string) => ({
  payerId,
  sourceAsset: xlm,
  sourceMaxAmount,
  targetAmount,
})

const base: OrderTerms = {
  destination: merchant,
  targetAsset: usd,
  targetTotalAmount: '300',
  plans: [
    { variant: 'A', legs: [direct('ege', '100'), direct('emir', '100'), direct('deniz', '100')] },
    { variant: 'B', legs: [direct('ege', '150'), direct('emir', '150')] },
  ],
}

const refuse = (terms: OrderTerms, reason: string) => {
  const result = checkTerms(terms)
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, reason)
}

test('Both plans must deliver the identical merchant total', () => {
  const accepted = checkTerms(base)
  assert.equal(accepted.ok, true)
  if (accepted.ok) assert.equal(accepted.targetTotalUnits, 3_000_000_000n)
})
test('A plan that underpays by one stroop is refused', () => {
  refuse(
    {
      ...base,
      plans: [{ variant: 'A', legs: [direct('ege', '150'), direct('emir', '149.9999999')] }],
    },
    'plan_total',
  )
})
test('An offer without a main plan is refused', () => {
  refuse({ ...base, plans: [{ variant: 'B', legs: [direct('ege', '300')] }] }, 'plan_variants')
})
test('A duplicated variant is refused', () => {
  refuse(
    {
      ...base,
      plans: [
        { variant: 'A', legs: [direct('ege', '300')] },
        { variant: 'A', legs: [direct('emir', '300')] },
      ],
    },
    'plan_variants',
  )
})
test('The same payer cannot hold two shares in one plan', () => {
  refuse(
    { ...base, plans: [{ variant: 'A', legs: [direct('ege', '150'), direct('ege', '150')] }] },
    'duplicate_payer',
  )
})
test('A converting leg must carry a signed source cap', () => {
  refuse(
    {
      ...base,
      plans: [
        { variant: 'A', legs: [{ ...converted('ege', '0', '300'), sourceMaxAmount: undefined }] },
      ],
    },
    'leg_source',
  )
})
test('A direct leg may not carry a source cap it cannot enforce', () => {
  refuse(
    {
      ...base,
      plans: [{ variant: 'A', legs: [{ ...direct('ege', '300'), sourceMaxAmount: '300' }] }],
    },
    'leg_source',
  )
})
test('A converting leg with a cap is accepted', () => {
  const mixed: OrderTerms = {
    ...base,
    plans: [{ variant: 'A', legs: [converted('ege', '1200', '300')] }],
  }
  assert.equal(checkTerms(mixed).ok, true)
})
test('A leg paying from another network is refused', () => {
  refuse(
    {
      ...base,
      plans: [
        {
          variant: 'A',
          legs: [{ ...direct('ege', '300'), sourceAsset: { ...usd, network: 'PUBLIC' } }],
        },
      ],
    },
    'leg_source',
  )
})
test('An unreadable destination or total is refused', () => {
  refuse({ ...base, destination: 'not-an-account' }, 'destination')
  refuse({ ...base, targetTotalAmount: '0' }, 'total_amount')
  refuse({ ...base, targetTotalAmount: '1.00000001' }, 'total_amount')
})
test('Two issuers of the same code are different assets', () => {
  const lookalike: AssetRef = { network: 'TESTNET', code: 'PPUSD', issuer: merchant }
  assert.equal(sameAsset(usd, lookalike), false)
  assert.equal(assetLabel(usd), `PPUSD:${issuer}`)
  assert.equal(assetLabel(xlm), 'XLM')
  assert.equal(isWellFormedAsset({ network: 'TESTNET', code: 'PPUSD', issuer: undefined }), false)
})
test('Plan and share lookup find the agreed split', () => {
  const backup = planOf(base, 'B')
  assert.ok(backup)
  assert.equal(payerShare(backup, 'ege')?.targetAmount, '150')
  assert.equal(payerShare(backup, 'deniz'), undefined)
})
