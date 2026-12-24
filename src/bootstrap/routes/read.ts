import type { FastifyInstance, FastifyReply } from 'fastify'
import { buildOrderView, type Viewer } from '../../adapters/view/orderView.ts'
import type { OrderSnapshot } from '../../application/ports.ts'
import type { Container } from '../container.ts'
import { problem, sessionOf } from '../http.ts'
import type { Session, SessionStore } from '../sessions.ts'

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

async function readAccess(
  container: Container,
  session: Session | undefined,
  orderId: string,
): Promise<Viewer | undefined> {
  if (!session && orderId !== container.config.demoOrderId) return undefined
  const snapshot = await container.services.store.readSnapshot(orderId)
  return snapshot ? viewerFor(session, snapshot.order, container.config.demoOrderId) : undefined
}

async function loadView(container: Container, orderId: string, viewer: Viewer) {
  const snapshot = await container.services.store.readSnapshot(orderId)
  if (!snapshot) return undefined
  return buildOrderView(snapshot, viewer, container.config.stellar)
}

export function registerReadRoutes(
  app: FastifyInstance,
  container: Container,
  sessions: SessionStore,
): void {
  app.get('/v1/orders/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const viewer = await readAccess(container, sessionOf(request, sessions), id)
    if (!viewer) return problem(reply, 403, 'forbidden', 'no session for this order')
    const view = await loadView(container, id, viewer)
    if (!view) return problem(reply, 404, 'not_found', 'order does not exist')
    reply.header('ETag', `"${view.version}"`)
    return reply.send(view)
  })

  app.get('/v1/orders/:id/receipt', async (request, reply) => {
    const { id } = request.params as { id: string }
    const viewer = await readAccess(container, sessionOf(request, sessions), id)
    if (!viewer) return problem(reply, 403, 'forbidden', 'no session for this order')
    const view = await loadView(container, id, viewer)
    if (!view) return problem(reply, 404, 'not_found', 'order does not exist')
    // A receipt exists only after a verified credit, never because a submission was accepted.
    if (!view.receipt) return problem(reply, 409, 'not_settled', 'no verified settlement yet')
    return reply.send(view.receipt)
  })

  app.get('/v1/orders/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string }
    const viewer = await readAccess(container, sessionOf(request, sessions), id)
    if (!viewer) return problem(reply, 403, 'forbidden', 'no session for this order')
    const since = Number(request.headers['last-event-id'] ?? 0)
    return streamOrder(reply, container, id, viewer, Number.isFinite(since) ? since : 0)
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
    const view = await loadView(container, orderId, viewer)
    if (!view) return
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
