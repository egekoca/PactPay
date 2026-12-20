import type { Clock } from '../../application/ports.ts'

export const systemClock: Clock = {
  nowSeconds: () => Math.floor(Date.now() / 1000),
}
