import type { Container } from '../container.ts'
import type { SessionStore } from '../sessions.ts'

export type RouteContext = Readonly<{ container: Container; sessions: SessionStore }>
export type OrderRoute = { Params: { id: string } }
