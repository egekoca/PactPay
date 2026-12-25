import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export type Session =
  | Readonly<{ role: 'merchant'; merchantId: string; open: boolean }>
  | Readonly<{ role: 'participant'; orderId: string; participantId: string }>

export type SessionStore = Readonly<{
  open: (session: Session) => string
  read: (token: string | undefined) => Session | undefined
}>

// Two plan windows of a day each and a day to refund. An invite cannot be redeemed twice, so a
// session that ended earlier would lock its holder out of a running order.
export const sessionLifetimeSeconds = 60 * 60 * 24 * 3

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

function sameSignature(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

const expirySchema = z.object({ exp: z.number() })
const sessionSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('merchant'),
    merchantId: z.string(),
    // A cookie without the flag belongs to the house merchant, never to an open session.
    open: z.boolean().catch(false),
  }),
  z.object({ role: z.literal('participant'), orderId: z.string(), participantId: z.string() }),
])

// Only a payload whose signature already matched reaches this point, so it is JSON we wrote.
function readPayload(payload: string, nowSeconds: number): Session | undefined {
  const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  const expiry = expirySchema.safeParse(parsed)
  if (!expiry.success || expiry.data.exp <= nowSeconds) return undefined
  return sessionSchema.safeParse(parsed).data
}

// A signed cookie carries the role itself, so the server derives it without shared memory. That
// matters on a serverless host where no two requests share a process. The token cannot be revoked
// before it expires, so the lifetime is no longer than one order can run.
export function createSessionStore(
  nowSeconds: () => number,
  secret: string = randomBytes(32).toString('hex'),
): SessionStore {
  return {
    open: (session) => {
      const body = { ...session, exp: nowSeconds() + sessionLifetimeSeconds }
      const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url')
      return `${payload}.${sign(payload, secret)}`
    },
    read: (token) => {
      if (!token) return undefined
      const [payload, signature] = token.split('.')
      if (!payload || !signature) return undefined
      if (!sameSignature(signature, sign(payload, secret))) return undefined
      return readPayload(payload, nowSeconds())
    },
  }
}
