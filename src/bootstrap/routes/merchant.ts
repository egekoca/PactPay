import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { toOrderTerms } from '../../adapters/view/fromInput.ts'
import { openAttempt } from '../../application/attempt.ts'
import { createOrder } from '../../application/createOrder.ts'
import { publishStep, reconcile } from '../../application/publish.ts'
import { offerRefund, submitRefund } from '../../application/refunds.ts'
import { releaseOrder } from '../../application/release.ts'
import { createOrderSchema, refundSchema, releaseOrderSchema } from '../../contracts/order.ts'
import type { Container } from '../container.ts'
import {
  digestOf,
  idempotencyKey,
  problem,
  sessionOf,
  setSessionCookie,
  statusFor,
  versionMismatch,
} from '../http.ts'
import type { SessionStore } from '../sessions.ts'

type Context = Readonly<{ container: Container; sessions: SessionStore }>

function merchantOf(request: FastifyRequest, sessions: SessionStore) {
  const session = sessionOf(request, sessions)
  return session?.role === 'merchant' ? session : undefined
}

function merchantIdOf(request: FastifyRequest, sessions: SessionStore): string | undefined {
  return merchantOf(request, sessions)?.merchantId
}

async function guardReplay(
  context: Context,
  actorId: string,
  operation: string,
  key: string | undefined,
  body: unknown,
): Promise<'proceed' | 'conflict' | 'replay'> {
  if (!key) return 'proceed'
  const seen = await context.container.services.store.recordIdempotency(
    actorId,
    operation,
    key,
    digestOf(body),
    '',
  )
  if (seen === 'conflict') return 'conflict'
  return seen.kind === 'fresh' ? 'proceed' : 'replay'
}

async function openSession(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as { key?: unknown } | undefined
  const { config } = context.container
  if (body?.key !== config.merchantKey) {
    return problem(reply, 401, 'bad_key', 'merchant key is not accepted')
  }
  const token = context.sessions.open({
    role: 'merchant',
    merchantId: config.merchantId,
    open: false,
  })
  setSessionCookie(request, reply, token, config.stellar.network === 'PUBLIC')
  return reply.send({ role: 'merchant' })
}

// Anyone may act as a merchant on Testnet. Each visitor gets a fresh merchant id, so the session
// reaches nothing except the orders it creates itself.
async function openTestSession(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const { config, services } = context.container
  if (config.stellar.network !== 'TESTNET' || !config.signingEnabled) {
    return problem(reply, 403, 'forbidden', 'open sessions exist only on a signing Testnet server')
  }
  const merchantId = services.ids.newId()
  const token = context.sessions.open({ role: 'merchant', merchantId, open: true })
  setSessionCookie(request, reply, token, false)
  return reply.status(201).send({ role: 'merchant' })
}

async function postOrder(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const merchant = merchantOf(request, context.sessions)
  if (!merchant) return problem(reply, 403, 'forbidden', 'merchant only')
  const { merchantId } = merchant
  const parsed = createOrderSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const replay = await guardReplay(
    context,
    merchantId,
    'create_order',
    idempotencyKey(request),
    request.body,
  )
  if (replay === 'conflict') {
    return problem(reply, 409, 'idempotency_conflict', 'same key with a different body')
  }
  const result = await createOrder(context.container.services, {
    merchantId,
    bookingRef: parsed.data.bookingRef,
    terms: toOrderTerms(parsed.data),
    participants: parsed.data.participants,
    primaryHoldSeconds: parsed.data.primaryHoldSeconds,
    backupHoldSeconds: parsed.data.backupHoldSeconds,
  })
  if (!result.ok) return problem(reply, statusFor(result.error), result.error, result.detail)
  const channel = merchant.open
    ? context.container.services.ledger.orderChannel(result.value.orderId)
    : undefined
  return reply.status(201).send({ ...result.value, ...(channel ? { channel } : {}) })
}

async function postAttempt(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const merchant = merchantOf(request, context.sessions)
  if (!merchant) return problem(reply, 403, 'forbidden', 'merchant only')
  if (!context.container.config.signingEnabled) {
    return problem(reply, 503, 'no_channel', 'no fee channel is configured on this server')
  }
  const { id } = request.params as { id: string }
  const current = await context.container.services.store.readSnapshot(id)
  if (!current) return problem(reply, 404, 'not_found', 'order does not exist')
  if (versionMismatch(request, current.order.version)) {
    return problem(reply, 412, 'stale_version', 'reload the order and try again')
  }
  const result = await openAttempt(context.container.services, {
    orderId: id,
    merchantId: merchant.merchantId,
    isolatedChannel: merchant.open,
  })
  if (!result.ok) return problem(reply, statusFor(result.error), result.error, result.detail)
  return reply.status(201).send(result.value)
}

async function postRelease(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const merchantId = merchantIdOf(request, context.sessions)
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params as { id: string }
  const parsed = releaseOrderSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const current = await context.container.services.store.readSnapshot(id)
  if (!current) return problem(reply, 404, 'not_found', 'order does not exist')
  if (versionMismatch(request, current.order.version)) {
    return problem(reply, 412, 'stale_version', 'reload the order and try again')
  }
  const replay = await guardReplay(
    context,
    merchantId,
    `release:${id}`,
    idempotencyKey(request),
    request.body,
  )
  if (replay === 'conflict') {
    return problem(reply, 409, 'idempotency_conflict', 'same key with a different body')
  }
  const result = await releaseOrder(context.container.services, {
    orderId: id,
    merchantId,
    variant: parsed.data.variant,
    inventoryConfirmedFor: parsed.data.inventoryConfirmedFor,
  })
  if (!result.ok) return problem(reply, statusFor(result.error), result.error, result.detail)
  // Publishing runs here as well as in the worker. A serverless host has no background process,
  // and the claim is idempotent, so whichever side reaches the job first is the only publisher.
  const published = await publishStep(context.container.services, id)
  // 202 reports that a publication was attempted. It is not a receipt.
  return reply.status(202).send({ ...result.value, stage: published?.stage ?? 'QUEUED' })
}

async function postReconcile(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const merchantId = merchantIdOf(request, context.sessions)
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params as { id: string }
  const snapshot = await context.container.services.store.readSnapshot(id)
  if (!snapshot) return problem(reply, 404, 'not_found', 'order does not exist')
  if (snapshot.order.merchantId !== merchantId)
    return problem(reply, 403, 'forbidden', 'not the merchant')
  const report = await reconcile(context.container.services, id)
  return reply.send(report ?? { stage: 'none', detail: 'nothing to reconcile' })
}

async function postRefund(context: Context, request: FastifyRequest, reply: FastifyReply) {
  const merchantId = merchantIdOf(request, context.sessions)
  if (!merchantId) return problem(reply, 403, 'forbidden', 'merchant only')
  const { id } = request.params as { id: string }
  const body = request.body as { signedXdr?: unknown } | undefined
  if (body?.signedXdr === undefined) {
    // Step one returns the body the merchant must sign. It moves nothing on its own.
    const offer = await offerRefund(context.container.services, id, merchantId)
    if (!offer.ok) return problem(reply, statusFor(offer.error), offer.error, offer.detail)
    return reply.status(201).send(offer.value)
  }
  const parsed = refundSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const sent = await submitRefund(context.container.services, id, merchantId, parsed.data.signedXdr)
  if (!sent.ok) return problem(reply, statusFor(sent.error), sent.error, sent.detail)
  return reply.send(sent.value)
}

export function registerMerchantRoutes(
  app: FastifyInstance,
  container: Container,
  sessions: SessionStore,
): void {
  const context: Context = { container, sessions }
  app.post('/v1/merchant/session', (request, reply) => openSession(context, request, reply))
  app.post('/v1/merchant/test-session', (request, reply) =>
    openTestSession(context, request, reply),
  )
  app.post('/v1/orders', (request, reply) => postOrder(context, request, reply))
  app.post('/v1/orders/:id/attempts', (request, reply) => postAttempt(context, request, reply))
  app.post('/v1/orders/:id/release', (request, reply) => postRelease(context, request, reply))
  app.post('/v1/orders/:id/reconcile', (request, reply) => postReconcile(context, request, reply))
  app.post('/v1/orders/:id/refunds', (request, reply) => postRefund(context, request, reply))
}
