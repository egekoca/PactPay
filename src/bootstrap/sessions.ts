import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export type Session =
  | Readonly<{ role: 'merchant'; merchantId: string; open: boolean }>
  | Readonly<{ role: 'participant'; orderId: string; participantId: string }>

export type SessionStore = Readonly<{
  open: (session: Session) => string
  read: (token: string | undefined) => Session | undefined
  close: (token: string) => void
}>

const livingSeconds = 60 * 60 * 6

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

function sameSignature(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function readPayload(payload: string): Session | undefined {
  const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  const row = parsed as Record<string, unknown>
  if (row.role === 'merchant' && typeof row.merchantId === 'string') {
    return { role: 'merchant', merchantId: row.merchantId, open: row.open === true }
  }
  if (
    row.role === 'participant' &&
    typeof row.orderId === 'string' &&
    typeof row.participantId === 'string'
  ) {
    return { role: 'participant', orderId: row.orderId, participantId: row.participantId }
  }
  return undefined
}

// A signed cookie carries the role itself, so the server derives it without shared memory. That
// matters on a serverless host where no two requests share a process. The token cannot be revoked
// before it expires, so the lifetime is kept short.
export function createSessionStore(
  nowSeconds: () => number,
  secret: string = randomBytes(32).toString('hex'),
): SessionStore {
  return {
    open: (session) => {
      const body = { ...session, exp: nowSeconds() + livingSeconds }
      const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url')
      return `${payload}.${sign(payload, secret)}`
    },
    read: (token) => {
      if (!token) return undefined
      const [payload, signature] = token.split('.')
      if (!payload || !signature) return undefined
      if (!sameSignature(signature, sign(payload, secret))) return undefined
      try {
        const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        const expiry = (parsed as { exp?: unknown }).exp
        if (typeof expiry !== 'number' || expiry <= nowSeconds()) return undefined
        return readPayload(payload)
      } catch {
        return undefined
      }
    },
    close: () => undefined,
  }
}
