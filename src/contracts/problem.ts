import { z } from 'zod'

export const problemSchema = z.object({
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
})
export type Problem = z.infer<typeof problemSchema>
