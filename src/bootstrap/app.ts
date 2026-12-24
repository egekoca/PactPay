import Fastify, { type FastifyInstance } from 'fastify'
import { systemClock } from '../adapters/system/clock.ts'
import type { Container } from './container.ts'
import { createThrottle, problem, readCookie, sessionCookieName } from './http.ts'
import { registerMerchantRoutes } from './routes/merchant.ts'
import { registerParticipantRoutes } from './routes/participant.ts'
import { registerReadRoutes } from './routes/read.ts'
import { createSessionStore, type SessionStore } from './sessions.ts'

export type App = Readonly<{ app: FastifyInstance; sessions: SessionStore }>

const requestsPerMinute = 120
const trialsPerMinute = 20

export function createApp(container: Container, nowSeconds = systemClock.nowSeconds): App {
  const sessions = createSessionStore(nowSeconds, container.config.sessionSecret)
  const app = Fastify({
    logger: false,
    bodyLimit: 262_144,
    trustProxy: container.config.trustProxy,
  })
  // A documented bodyless POST, such as asking for a refund offer, must not be a parse error.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = typeof body === 'string' ? body.trim() : ''
    if (text === '') return done(null, {})
    try {
      return done(null, JSON.parse(text))
    } catch (error) {
      return done(error as Error, undefined)
    }
  })
  const throttle = createThrottle(requestsPerMinute, 60_000, () => nowSeconds() * 1000)
  const trials = createThrottle(trialsPerMinute, 60_000, () => nowSeconds() * 1000)
  app.addHook('onSend', async (_request, reply, payload) => {
    // Every answer here reflects live order state. Letting a browser or an edge reuse one hides
    // a signature that has already been collected.
    reply.header('Cache-Control', 'no-store')
    return payload
  })
  app.addHook('onRequest', async (request, reply) => {
    // A session is the billable actor. Without one the connection address is the next best key.
    const token = readCookie(request, sessionCookieName(request))
    const key = token && sessions.read(token) ? token : request.ip
    const opensSession = request.url.startsWith('/v1/merchant/test-session')
    if (!throttle.allow(key) || (opensSession && !trials.allow(request.ip))) {
      return problem(reply, 429, 'too_many_requests', 'slow down and retry shortly')
    }
    return undefined
  })
  app.get('/v1/health', async () => ({
    network: container.config.stellar.network,
    signingEnabled: container.config.signingEnabled,
    channel: container.config.signingEnabled ? container.config.stellar.channelAddress : null,
    store: container.config.databaseUrl ? 'postgres' : 'memory',
  }))
  app.get('/v1/demo', async () => ({ orderId: container.config.demoOrderId ?? null }))
  registerMerchantRoutes(app, container, sessions)
  registerParticipantRoutes(app, container, sessions)
  registerReadRoutes(app, container, sessions)
  return { app, sessions }
}
