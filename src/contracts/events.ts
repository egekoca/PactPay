import { z } from 'zod'
import { orderViewSchema } from './view.ts'

export const orderEventSchema = z.object({
  kind: z.literal('order.updated'),
  orderId: z.string(),
  version: z.number().int(),
  order: orderViewSchema,
})
export const streamEventSchema = z.discriminatedUnion('kind', [
  orderEventSchema,
  z.object({ kind: z.literal('stream.ready'), orderId: z.string(), version: z.number().int() }),
])

export type OrderEvent = z.infer<typeof orderEventSchema>
export type StreamEvent = z.infer<typeof streamEventSchema>
