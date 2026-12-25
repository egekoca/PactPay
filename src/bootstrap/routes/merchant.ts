import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { toOrderTerms } from '../../adapters/view/fromInput.ts'
import { openAttempt } from '../../application/attempt.ts'
import { createOrder, repeatOrder } from '../../application/createOrder.ts'
import { publishStep, recover } from '../../application/publish.ts'
import { offerRefund, readBackRefund, submitRefund } from '../../application/refunds.ts'
import { releaseOrder } from '../../application/release.ts'
import {
  createOrderSchema,
  merchantKeySchema,
  refundSchema,
  releaseOrderSchema,
} from '../../contracts/order.ts'
import type { Container } from '../container.ts'
import {
  digestOf,
  idempotencyKey,
  problem,
  refuse,
  refuseStaleVersion,
  sessionOf,
  setSessionCookie,
  versionMismatch,
} from '../http.ts'
import type { SessionStore } from '../sessions.ts'
import type { OrderRoute, RouteContext } from './context.ts'

function merchantOf(request: FastifyRequest, sessions: SessionStore) {
  const session = sessionOf(request, sessions)
  return session?.role === 'merchant' ? session : undefined
}

// Undefined without a key, 'conflict' when the actor already used it for a different body, and
// otherwise the reference stored with the first use.
async function claimKey(
  context: RouteContext,
  request: FastifyRequest,
  actorId: string,
  operation: string,
  resultRef = '',
) {
  const key = idempotencyKey(request)
  if (!key) return undefined
  const { store } = context.container.services
  const digest = digestOf(request.body)
  return store.recordIdempotency(actorId, operation, key, digest, resultRef)
}

function refuseReusedKey(reply: FastifyReply) {
  return problem(reply, 409, 'idempotency_conflict', 'same key with a different body')
}

async function openSession(context: RouteContext, request: FastifyRequest, reply: FastifyReply) {
  const { config } = context.container
  const body = merchantKeySchema.safeParse(request.body)
  if (!config.merchantKey || body.data?.key !== config.merchantKey) {
    return problem(reply, 401, 'bad_key', 'merchant key is not accepted')
  }
  const token = context.sessions.open({
    role: 'merchant',
    merchantId: config.merchantId,
    open: false,
  })
  setSessionCookie(request, reply, token, config.stellar.network)
  return reply.send({ role: 'merchant' })
}

// Anyone may act as a merchant on Testnet. Each visitor gets a fresh merchant id, so the session
// reaches nothing except the orders it creates itself. Asking again keeps that id, or a second
// order would lock the visitor out of the first.
async function openTestSession(
  context: RouteContext,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { config, services } = context.container
  if (config.stellar.network !== 'TESTNET' || !config.signingEnabled) {
    return problem(reply, 403, 'forbidden', 'open sessions exist only on a signing Testnet server')
  }
  const current = merchantOf(request, context.sessions)
  const merchantId = current?.open ? current.merchantId : services.ids.newId()
  const token = context.sessions.open({ role: 'merchant', merchantId, open: true })
  setSessionCookie(request, reply, token, config.stellar.network)
  return reply.status(201).send({ role: 'merchant' })
}

async function postOrder(context: RouteContext, request: FastifyRequest, reply: FastifyReply) {
  const merchant = merchantOf(request, context.sessions)
  if (!merchant) return problem(reply, 403, 'forbidden', 'merchant only')
  const { merchantId } = merchant
  const parsed = createOrderSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const { services } = context.container
  const freshId = services.ids.newId()
  const claim = await claimKey(context, request, merchantId, 'create_order', freshId)
  if (claim === 'conflict') return refuseReusedKey(reply)
  const orderId = claim?.resultRef || freshId
  const channel = merchant.open ? { channel: services.ledger.orderChannel(orderId) } : {}
  const repeated = claim?.kind === 'replay' ? await repeatOrder(services, orderId) : undefined
  if (repeated) return reply.status(201).send({ ...repeated, ...channel })
  const result = await createOrder(services, {
    orderId,
    merchantId,
    bookingRef: parsed.data.bookingRef,
    terms: toOrderTerms(parsed.data),
    participants: parsed.data.participants,
    primaryHoldSeconds: parsed.data.primaryHoldSeconds,
    backupHoldSeconds: parsed.data.backupHoldSeconds,
  })
  if (!result.ok) return refuse(reply, result)
  return reply.status(201).send({ ...result.value, ...channel })
}

async function postAttempt(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const merchant = merchantOf(request, context.sessions)
  if (!merchant) return problem(reply, 403, 'forbidden', 'merchant only')
  if (!context.container.config.signingEnabled) {
    return problem(reply, 503, 'no_channel', 'no fee channel is configured on this server')
  }
  const { id } = request.params
  const current = await context.container.services.store.readSnapshot(id)
  if (!current) return problem(reply, 404, 'not_found', 'order does not exist')
  if (versionMismatch(request, current.order.version)) {
    return refuseStaleVersion(reply)
  }
  const result = await openAttempt(context.container.services, {
    orderId: id,
    merchantId: merchant.merchantId,
    isolatedChannel: merchant.open,
  })
  if (!result.ok) return refuse(reply, result)
  return reply.status(201).send(result.value)
}

async function postRelease(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const merchantId = merchantOf(request, context.sessions)?.merchantId
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params
  const parsed = releaseOrderSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const current = await context.container.services.store.readSnapshot(id)
  if (!current) return problem(reply, 404, 'not_found', 'order does not exist')
  if (versionMismatch(request, current.order.version)) {
    return refuseStaleVersion(reply)
  }
  if ((await claimKey(context, request, merchantId, `release:${id}`)) === 'conflict')
    return refuseReusedKey(reply)
  const result = await releaseOrder(context.container.services, {
    orderId: id,
    merchantId,
    variant: parsed.data.variant,
    inventoryConfirmedFor: parsed.data.inventoryConfirmedFor,
  })
  if (!result.ok) return refuse(reply, result)
  // Publishing runs here as well as in the worker. A serverless host has no background process,
  // and the claim is idempotent, so whichever side reaches the job first is the only publisher.
  const published = await publishStep(context.container.services, id)
  // 202 reports that a publication was attempted. It is not a receipt.
  return reply.status(202).send({ ...result.value, stage: published?.stage ?? 'QUEUED' })
}

async function postReconcile(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const merchantId = merchantOf(request, context.sessions)?.merchantId
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params
  const snapshot = await context.container.services.store.readSnapshot(id)
  if (!snapshot) return problem(reply, 404, 'not_found', 'order does not exist')
  if (snapshot.order.merchantId !== merchantId)
    return problem(reply, 403, 'forbidden', 'not the merchant')
  const refund = await readBackRefund(context.container.services, snapshot)
  if (refund) {
    if (!refund.ok) return refuse(reply, refund)
    const { state, transactionHash } = refund.value
    return reply.send({ stage: state, transactionHash, detail: 'refund' })
  }
  const report = await recover(context.container.services, id)
  if (!report) return reply.send({ stage: 'none', detail: 'nothing to reconcile' })
  const { attemptId, stage, transactionHash, detail } = report
  return reply.send({ attemptId, stage, transactionHash, detail })
}

function carriesSignature(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false
  return 'signedXdr' in body && body.signedXdr !== undefined
}

async function postRefund(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const merchantId = merchantOf(request, context.sessions)?.merchantId
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params
  if (!carriesSignature(request.body)) {
    // Step one returns the body the merchant must sign. It moves nothing on its own.
    const offer = await offerRefund(context.container.services, id, merchantId)
    if (!offer.ok) return refuse(reply, offer)
    const { networkPassphrase } = context.container.services.ledger
    return reply.status(201).send({ ...offer.value, networkPassphrase })
  }
  const parsed = refundSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const sent = await submitRefund(context.container.services, id, merchantId, parsed.data.signedXdr)
  if (!sent.ok) return refuse(reply, sent)
  return reply.send(sent.value)
}

export function registerMerchantRoutes(
  app: FastifyInstance,
  container: Container,
  sessions: SessionStore,
): void {
  const context: RouteContext = { container, sessions }
  app.post('/v1/merchant/session', (request, reply) => openSession(context, request, reply))
  app.post('/v1/merchant/test-session', (request, reply) =>
    openTestSession(context, request, reply),
  )
  app.post('/v1/orders', (request, reply) => postOrder(context, request, reply))
  app.post<OrderRoute>('/v1/orders/:id/attempts', (request, reply) =>
    postAttempt(context, request, reply),
  )
  app.post<OrderRoute>('/v1/orders/:id/release', (request, reply) =>
    postRelease(context, request, reply),
  )
  app.post<OrderRoute>('/v1/orders/:id/reconcile', (request, reply) =>
    postReconcile(context, request, reply),
  )
  app.post<OrderRoute>('/v1/orders/:id/refunds', (request, reply) =>
    postRefund(context, request, reply),
  )
}
