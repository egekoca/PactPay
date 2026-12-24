import { z } from 'zod'
import { accountIdSchema, assetRefSchema, decimalAmountSchema } from './asset.ts'

export const planVariantSchema = z.enum(['A', 'B'])
export const participantIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/, 'participant id')
export const bookingRefSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._-]+$/, 'booking ref')

export const paymentLegSchema = z.object({
  payerId: participantIdSchema,
  sourceAsset: assetRefSchema,
  sourceMaxAmount: decimalAmountSchema.optional(),
  targetAmount: decimalAmountSchema,
})
export const planTermsSchema = z.object({
  variant: planVariantSchema,
  legs: z.array(paymentLegSchema).min(1).max(8),
})
export const createOrderSchema = z.object({
  bookingRef: bookingRefSchema,
  destination: accountIdSchema,
  targetAsset: assetRefSchema,
  targetTotalAmount: decimalAmountSchema,
  participants: z
    .array(z.object({ id: participantIdSchema, displayName: z.string().min(1).max(40) }))
    .min(1)
    .max(8),
  plans: z.array(planTermsSchema).min(1).max(2),
  primaryHoldSeconds: z.number().int().min(60).max(86_400),
  backupHoldSeconds: z.number().int().min(60).max(86_400),
})

export const merchantKeySchema = z.object({ key: z.string() })
export const redeemInviteSchema = z.object({ code: z.string().min(16).max(128) })
export const joinOrderSchema = z.object({ address: accountIdSchema })
export const releaseOrderSchema = z.object({
  variant: planVariantSchema,
  inventoryConfirmedFor: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
})
export const approvalSchema = z.object({
  participantId: participantIdSchema,
  variant: planVariantSchema,
  signedXdr: z.string().min(1).max(32_768),
})
export const refundSchema = z.object({ signedXdr: z.string().min(1).max(32_768) })

export const refundOfferSchema = z.object({
  bodyHash: z.string(),
  unsignedXdr: z.string(),
  networkPassphrase: z.string(),
})

export const createdOrderSchema = z.object({
  orderId: z.string(),
  invites: z.array(z.object({ participantId: participantIdSchema, code: z.string() })),
  // Present for an open Testnet merchant, who funds the order's own fee channel.
  channel: accountIdSchema.optional(),
})
export const membershipSchema = z.object({
  orderId: z.string(),
  participantId: participantIdSchema,
})
export const planBodySchema = z.object({
  variant: planVariantSchema,
  bodyHash: z.string(),
  unsignedXdr: z.string(),
  networkPassphrase: z.string(),
})
export const readinessSchema = z.object({
  plans: z.array(z.object({ variant: planVariantSchema, payable: z.boolean() })),
})
export const demoOrderSchema = z.object({ orderId: z.string().nullable() })

export type CreateOrderInput = z.infer<typeof createOrderSchema>
export type PlanVariant = z.infer<typeof planVariantSchema>
