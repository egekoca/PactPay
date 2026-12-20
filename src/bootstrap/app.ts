import Fastify, { type FastifyInstance } from 'fastify'
import { systemClock } from '../adapters/system/clock.ts'
import type { Container } from './container.ts'
import { registerMerchantRoutes } from './routes/merchant.ts'
import { registerParticipantRoutes } from './routes/participant.ts'
import { registerReadRoutes } from './routes/read.ts'
import { createSessionStore, type SessionStore } from './sessions.ts'

export type App = Readonly<{ app: FastifyInstance; sessions: SessionStore }>

export function createApp(container: Container, nowSeconds = systemClock.nowSeconds): App {
  const sessions = createSessionStore(nowSeconds)
  const app = Fastify({ logger: false, bodyLimit: 262_144 })
  app.get('/v1/health', async () => ({
    network: container.config.stellar.network,
    signingEnabled: container.config.signingEnabled,
    channel: container.config.signingEnabled ? container.config.stellar.channelAddress : null,
    store: container.config.databaseUrl ? 'postgres' : 'memory',
  }))
  registerMerchantRoutes(app, container, sessions)
  registerParticipantRoutes(app, container, sessions)
  registerReadRoutes(app, container, sessions)
  return { app, sessions }
}
