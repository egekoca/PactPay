import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { logLine } from '../../adapters/system/log.ts'
import { buildOrderView, type Viewer } from '../../adapters/view/orderView.ts'
import type { OrderSnapshot } from '../../application/ports.ts'
import type { Container } from '../container.ts'
import { problem, sessionOf } from '../http.ts'
import type { Session, SessionStore } from '../sessions.ts'
import type { OrderRoute } from './context.ts'

function viewerFor(
  session: Session | undefined,
  { id: orderId, merchantId }: OrderSnapshot['order'],
  demoOrderId: string | undefined,
): Viewer | undefined {
  if (session?.role === 'merchant' && session.merchantId === merchantId) return { role: 'merchant' }
  if (session?.role === 'participant' && session.orderId === orderId) {
    return { role: 'participant', participantId: session.participantId }
  }
  if (demoOrderId && orderId === demoOrderId) return { role: 'observer' }
  return undefined
}

async function loadView(container: Container, orderId: string, viewer: Viewer) {
  const snapshot = await container.services.store.readSnapshot(orderId)
  return snapshot && buildOrderView(snapshot, viewer, container.config.stellar)
}

// An order that does not exist answers like one the session may not see, so ids cannot be probed.
async function openOrder(container: Container, session: Session | undefined, orderId: string) {
  const { demoOrderId, stellar } = container.config
  if (!session && orderId !== demoOrderId) return undefined
  const snapshot = await container.services.store.readSnapshot(orderId)
  const viewer = snapshot && viewerFor(session, snapshot.order, demoOrderId)
  return viewer && { viewer, view: buildOrderView(snapshot, viewer, stellar) }
}

export function registerReadRoutes(
  app: FastifyInstance,
  container: Container,
  sessions: SessionStore,
): void {
  const open = (request: FastifyRequest<OrderRoute>) =>
    openOrder(container, sessionOf(request, sessions), request.params.id)
  const refuseAccess = (reply: FastifyReply) =>
    problem(reply, 403, 'forbidden', 'no session for this order')

  app.get<OrderRoute>('/v1/orders/:id', async (request, reply) => {
    const opened = await open(request)
    if (!opened) return refuseAccess(reply)
    reply.header('ETag', `"${opened.view.version}"`)
    return reply.send(opened.view)
  })

  app.get<OrderRoute>('/v1/orders/:id/receipt', async (request, reply) => {
    const opened = await open(request)
    if (!opened) return refuseAccess(reply)
    const { receipt } = opened.view
    // A receipt exists only after a verified credit, never because a submission was accepted.
    if (!receipt) return problem(reply, 409, 'not_settled', 'no verified settlement yet')
    return reply.send(receipt)
  })

  app.get<OrderRoute>('/v1/orders/:id/events', async (request, reply) => {
    const opened = await open(request)
    if (!opened) return refuseAccess(reply)
    const since = Number(request.headers['last-event-id'] ?? 0)
    const lastSeenVersion = Number.isFinite(since) ? since : 0
    return streamOrder(reply, container, request.params.id, opened.viewer, lastSeenVersion)
  })
}

async function streamOrder(
  reply: FastifyReply,
  container: Container,
  orderId: string,
  viewer: Viewer,
  lastSeenVersion: number,
): Promise<FastifyReply> {
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  })
  // The event id is the order version, so a reconnect with Last-Event-ID tells the server what
  // the client already saw. Any gap is answered with the whole current order, never a diff.
  const send = (kind: string, version: number, payload: unknown) => {
    reply.raw.write(`id: ${version}\nevent: ${kind}\ndata: ${JSON.stringify(payload)}\n\n`)
  }
  const push = async () => {
    const view = await loadView(container, orderId, viewer).catch((error: Error) => {
      // The headers are gone, so no error answer is possible. The client reconnects by itself.
      process.stderr.write(`${logLine('error', { event: 'stream', reason: error.name })}\n`)
      reply.raw.end()
      return undefined
    })
    if (!view || reply.raw.writableEnded) return
    send('order.updated', view.version, {
      kind: 'order.updated',
      orderId,
      version: view.version,
      order: view,
    })
  }
  const unsubscribe = container.subscribe((changedOrderId) => {
    if (changedOrderId === orderId) void push()
  })
  const beat = setInterval(() => reply.raw.write(': keep-alive\n\n'), 15_000)
  reply.raw.on('close', () => {
    clearInterval(beat)
    unsubscribe()
  })
  send('stream.ready', lastSeenVersion, { kind: 'stream.ready', orderId, version: lastSeenVersion })
  await push()
  return reply
}
