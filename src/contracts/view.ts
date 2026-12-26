import { z } from 'zod'
import { accountIdSchema, decimalAmountSchema, networkSchema } from './asset.ts'
import { participantIdSchema, planVariantSchema } from './order.ts'

export const attemptStageSchema = z.enum([
  'COLLECTING',
  'SIGNING',
  'SUBMITTED',
  'UNKNOWN',
  'SETTLED',
  'FAILED',
  'EXPIRED',
  'VOID',
])
export const orderStatusSchema = z.enum(['OPEN', 'PAID', 'CANCELLED', 'REFUNDED'])

export const legViewSchema = z.object({
  payerId: participantIdSchema,
  targetAmount: decimalAmountSchema,
  sourceLabel: z.string(),
  sourceMaxAmount: decimalAmountSchema.optional(),
  converts: z.boolean(),
})
export const planViewSchema = z.object({
  variant: planVariantSchema,
  legs: z.array(legViewSchema),
  startSeconds: z.number().int(),
  endSeconds: z.number().int(),
  bodyHash: z.string().optional(),
  referenceAmount: decimalAmountSchema.optional(),
  signedBy: z.array(participantIdSchema),
  requiredPayers: z.array(participantIdSchema),
  open: z.boolean(),
})
export const participantViewSchema = z.object({
  id: participantIdSchema,
  displayName: z.string(),
  address: accountIdSchema.optional(),
})
export const receiptViewSchema = z.object({
  variant: planVariantSchema,
  network: networkSchema,
  transactionHash: z.string(),
  ledgerSequence: z.number().int(),
  confirmedAtSeconds: z.number().int(),
  destination: accountIdSchema,
  assetLabel: z.string(),
  creditedAmount: decimalAmountSchema,
  explorerUrl: z.string().optional(),
})
export const refundStateSchema = z.enum([
  'REQUESTED',
  'SUBMITTED',
  'UNKNOWN',
  'CONFIRMED',
  'FAILED',
])
export const refundViewSchema = z.object({
  state: refundStateSchema,
  transactionHash: z.string().optional(),
  explorerUrl: z.string().optional(),
})
export const orderViewSchema = z.object({
  id: z.string(),
  bookingRef: z.string(),
  version: z.number().int(),
  status: orderStatusSchema,
  network: networkSchema,
  destination: accountIdSchema,
  targetAssetLabel: z.string(),
  targetTotalAmount: decimalAmountSchema,
  settledAmount: decimalAmountSchema,
  stage: attemptStageSchema.optional(),
  channel: accountIdSchema.optional(),
  sequence: z.string().optional(),
  participants: z.array(participantViewSchema),
  plans: z.array(planViewSchema),
  receipt: receiptViewSchema.optional(),
  refund: refundViewSchema.optional(),
  backupReleased: z.boolean(),
  viewerId: participantIdSchema.optional(),
  viewerRole: z.enum(['merchant', 'participant', 'observer']),
})

export type LegView = z.infer<typeof legViewSchema>
export type PlanView = z.infer<typeof planViewSchema>
export type ReceiptView = z.infer<typeof receiptViewSchema>
export type RefundView = z.infer<typeof refundViewSchema>
export type OrderView = z.infer<typeof orderViewSchema>
export type AttemptStage = z.infer<typeof attemptStageSchema>
export type OrderStatus = z.infer<typeof orderStatusSchema>
