import { createHash } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Failure, UseCaseError } from '../application/result.ts'
import type { StellarNetwork } from '../domain/asset.ts'
import { type Session, type SessionStore, sessionLifetimeSeconds } from './sessions.ts'

const sessionCookie = 'pp_session'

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

export function problem(reply: FastifyReply, status: number, code: string, detail: string) {
  return reply.status(status).send({ status, code, detail })
}

export function refuse(reply: FastifyReply, failure: Failure) {
  return problem(reply, statusByError[failure.error], failure.error, failure.detail)
}

export function refuseStaleVersion(reply: FastifyReply) {
  return problem(reply, 412, 'stale_version', 'reload the order and try again')
}

export function readCookie(request: FastifyRequest, name: string): string | undefined {
  const header = request.headers.cookie
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key !== name) continue
    try {
      return decodeURIComponent(rest.join('='))
    } catch {
      // A cookie this server wrote always decodes, so anything else is no session.
      return undefined
    }
  }
  return undefined
}

// One browser may hold the merchant and several guests, each in its own tab. The seat picks which
// HttpOnly cookie speaks, and each cookie still carries only its own signed role.
export function sessionCookieName(request: FastifyRequest): string {
  // An event stream cannot send headers, so it names its seat in the address.
  const query = new URL(request.url, 'http://localhost').searchParams.get('seat')
  const seat = request.headers['x-pactpay-seat'] ?? query
  return typeof seat === 'string' && /^[a-z]{1,12}$/.test(seat)
    ? `${sessionCookie}_${seat}`
    : sessionCookie
}

export function setSessionCookie(
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
  network: StellarNetwork,
): void {
  const flags = ['Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${sessionLifetimeSeconds}`]
  if (network === 'PUBLIC' || request.protocol === 'https') flags.push('Secure')
  reply.header(
    'Set-Cookie',
    `${sessionCookieName(request)}=${encodeURIComponent(token)}; ${flags.join('; ')}`,
  )
}

export function sessionOf(request: FastifyRequest, sessions: SessionStore): Session | undefined {
  return sessions.read(readCookie(request, sessionCookieName(request)))
}

export function digestOf(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value ?? null), 'utf8')
    .digest('hex')
}

// api.md: a mutation against an existing resource carries If-Match. A stale version is 412 so a
// client acting on an old view never overwrites a newer decision.
export function versionMismatch(request: FastifyRequest, version: number): boolean {
  const header = request.headers['if-match']
  if (typeof header !== 'string' || header === '*') return false
  const offered = header
    .split(',')
    .map((entry) => entry.trim().replace(/^W\//, '').replace(/"/g, ''))
  return !offered.includes(String(version))
}

export type Throttle = Readonly<{ allow: (key: string) => boolean }>

export function createThrottle(limit: number, windowMs: number, nowMs: () => number): Throttle {
  const seen = new Map<string, number[]>()
  let sweptAt = nowMs()
  const forgetIdle = (now: number) => {
    if (now - sweptAt < windowMs) return
    sweptAt = now
    for (const [key, hits] of seen) {
      if (now - (hits.at(-1) ?? 0) >= windowMs) seen.delete(key)
    }
  }
  return {
    allow: (key) => {
      const now = nowMs()
      forgetIdle(now)
      const hits = (seen.get(key) ?? []).filter((at) => now - at < windowMs)
      // A refused request is not counted, so a caller that slows down is served again.
      const allowed = hits.length < limit
      if (allowed) hits.push(now)
      seen.set(key, hits)
      return allowed
    },
  }
}

export function idempotencyKey(request: FastifyRequest): string | undefined {
  const value = request.headers['idempotency-key']
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) return undefined
  return value
}
