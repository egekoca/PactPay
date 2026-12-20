import { z } from 'zod'

export const networkSchema = z.enum(['TESTNET', 'PUBLIC', 'LOCAL'])
export const accountIdSchema = z.string().regex(/^G[A-Z2-7]{55}$/, 'account id')
export const assetCodeSchema = z.string().regex(/^[A-Za-z0-9]{1,12}$/, 'asset code')
export const decimalAmountSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,7})?$/, 'decimal amount')

export const assetRefSchema = z.object({
  network: networkSchema,
  code: assetCodeSchema,
  issuer: accountIdSchema.optional(),
})

export type AssetRefInput = z.infer<typeof assetRefSchema>
