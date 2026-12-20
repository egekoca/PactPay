import { createHash } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { UseCaseError } from '../application/result.ts'
import type { Session, SessionStore } from './sessions.ts'

export const sessionCookie = 'pp_session'

const statusByError: Readonly<Record<UseCaseError, number>> = {
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  invalid_terms: 422,
  invalid_state: 409,
  invalid_signature: 422,
  not_ready: 409,
  ledger_unavailable: 503,
}

export function statusFor(error: UseCaseError): number {
  return statusByError[error]
}

export function problem(reply: FastifyReply, status: number, code: string, detail: string) {
  return reply.status(status).send({ status, code, detail })
}

export function readCookie(request: FastifyRequest, name: string): string | undefined {
  const header = request.headers.cookie
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return undefined
}

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean): void {
  const flags = ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=21600']
  if (secure) flags.push('Secure')
  reply.header('Set-Cookie', `${sessionCookie}=${encodeURIComponent(token)}; ${flags.join('; ')}`)
}

export function sessionOf(request: FastifyRequest, sessions: SessionStore): Session | undefined {
  return sessions.read(readCookie(request, sessionCookie))
}

export function digestOf(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value ?? null), 'utf8')
    .digest('hex')
}

export type IdempotencyVerdict =
  | Readonly<{ kind: 'proceed' }>
  | Readonly<{ kind: 'replay'; resultRef: string }>
  | Readonly<{ kind: 'conflict' }>

export function idempotencyKey(request: FastifyRequest): string | undefined {
  const value = request.headers['idempotency-key']
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) return undefined
  return value
}
