import { randomBytes } from 'node:crypto'

export type Session =
  | Readonly<{ role: 'merchant'; merchantId: string }>
  | Readonly<{ role: 'participant'; orderId: string; participantId: string }>

const livingSeconds = 60 * 60 * 6

export type SessionStore = Readonly<{
  open: (session: Session) => string
  read: (token: string | undefined) => Session | undefined
  close: (token: string) => void
}>

export function createSessionStore(nowSeconds: () => number): SessionStore {
  const sessions = new Map<string, Readonly<{ session: Session; expiresAt: number }>>()
  return {
    open: (session) => {
      const token = randomBytes(32).toString('base64url')
      sessions.set(token, { session, expiresAt: nowSeconds() + livingSeconds })
      return token
    },
    read: (token) => {
      if (!token) return undefined
      const found = sessions.get(token)
      if (!found) return undefined
      if (found.expiresAt <= nowSeconds()) {
        sessions.delete(token)
        return undefined
      }
      return found.session
    },
    close: (token) => {
      sessions.delete(token)
    },
  }
}
