import { z } from 'zod'
import { orderViewSchema } from './view.ts'

export const orderEventSchema = z.object({
  kind: z.literal('order.updated'),
  orderId: z.string(),
  version: z.number().int(),
  order: orderViewSchema,
})
