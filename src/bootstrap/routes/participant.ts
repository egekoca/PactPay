import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { submitApproval } from '../../application/approvals.ts'
import { bindAddress, redeemInvite } from '../../application/membership.ts'
import { readOwnReadiness } from '../../application/readiness.ts'
import { planRecordOf } from '../../application/snapshot.ts'
import { approvalSchema, joinOrderSchema, redeemInviteSchema } from '../../contracts/order.ts'
import { payerShare } from '../../domain/terms.ts'
import type { Container } from '../container.ts'
import {
  problem,
  refuse,
  refuseStaleVersion,
  sessionOf,
  setSessionCookie,
  versionMismatch,
} from '../http.ts'
import type { SessionStore } from '../sessions.ts'
import type { OrderRoute, RouteContext } from './context.ts'

type PlanBodyRoute = { Params: { id: string; variant: string } }
type ApprovalRoute = { Params: { hash: string } }
type Member = Readonly<{ orderId: string; participantId: string }>

function memberOf(request: FastifyRequest, sessions: SessionStore): Member | undefined {
  const session = sessionOf(request, sessions)
  if (session?.role !== 'participant') return undefined
  return { orderId: session.orderId, participantId: session.participantId }
}

async function postRedeem(context: RouteContext, request: FastifyRequest, reply: FastifyReply) {
  const parsed = redeemInviteSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const result = await redeemInvite(context.container.services, parsed.data.code)
  if (!result.ok) return refuse(reply, result)
  const token = context.sessions.open({ role: 'participant', ...result.value })
  setSessionCookie(request, reply, token, context.container.config.stellar.network === 'PUBLIC')
  return reply.send(result.value)
}

async function postAddress(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const { id } = request.params
  const member = memberOf(request, context.sessions)
  if (!member || member.orderId !== id) {
    return problem(reply, 403, 'forbidden', 'this session cannot act in this order')
  }
  const parsed = joinOrderSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  const result = await bindAddress(context.container.services, member, parsed.data.address)
  if (!result.ok) return refuse(reply, result)
  return reply.send(result.value)
}

async function getReadiness(
  context: RouteContext,
  request: FastifyRequest<OrderRoute>,
  reply: FastifyReply,
) {
  const member = memberOf(request, context.sessions)
  if (!member || member.orderId !== request.params.id) {
    return problem(reply, 403, 'forbidden', 'this session cannot act in this order')
  }
  const result = await readOwnReadiness(context.container.services, member)
  return result.ok ? reply.send(result.value) : refuse(reply, result)
}

async function getPlanBody(
  context: RouteContext,
  request: FastifyRequest<PlanBodyRoute>,
  reply: FastifyReply,
) {
  const { id, variant } = request.params
  const member = memberOf(request, context.sessions)
  if (!member || member.orderId !== id) {
    return problem(reply, 403, 'forbidden', 'this session cannot act in this order')
  }
  if (variant !== 'A' && variant !== 'B') {
    return problem(reply, 404, 'not_found', 'unknown plan variant')
  }
  const snapshot = await context.container.services.store.readSnapshot(id)
  const plan = snapshot && planRecordOf(snapshot, variant)
  if (!plan) return problem(reply, 404, 'not_found', 'no body for this plan')
  const leg = payerShare(plan, member.participantId)
  if (!leg) return problem(reply, 403, 'forbidden', 'this plan has no share for you')
  return reply.send({
    variant,
    bodyHash: plan.bodyHash,
    unsignedXdr: plan.unsignedXdr,
    yourTargetAmount: leg.targetAmount,
    yourSourceMaxAmount: leg.sourceMaxAmount ?? null,
    yourReferenceAmount: plan.references[member.participantId] ?? null,
    networkPassphrase: context.container.config.stellar.networkPassphrase,
  })
}

async function postApproval(
  context: RouteContext,
  request: FastifyRequest<ApprovalRoute>,
  reply: FastifyReply,
) {
  const { hash } = request.params
  const member = memberOf(request, context.sessions)
  if (!member) return problem(reply, 403, 'forbidden', 'participant only')
  const parsed = approvalSchema.safeParse(request.body)
  if (!parsed.success) return problem(reply, 422, 'invalid_body', parsed.error.message)
  if (parsed.data.participantId !== member.participantId) {
    return problem(reply, 403, 'forbidden', 'a session may only submit its own signature')
  }
  const snapshot = await context.container.services.store.readSnapshot(member.orderId)
  if (snapshot && versionMismatch(request, snapshot.order.version)) {
    return refuseStaleVersion(reply)
  }
  const plan = snapshot && planRecordOf(snapshot, parsed.data.variant)
  // The path hash and the body the server froze must agree before any signature is examined.
  if (!plan || plan.bodyHash !== hash) {
    return problem(reply, 409, 'stale_plan', 'this plan body is no longer current')
  }
  const result = await submitApproval(context.container.services, {
    ...member,
    variant: parsed.data.variant,
    signedXdr: parsed.data.signedXdr,
  })
  if (!result.ok) return refuse(reply, result)
  return reply.status(201).send(result.value)
}

export function registerParticipantRoutes(
  app: FastifyInstance,
  container: Container,
  sessions: SessionStore,
): void {
  const context: RouteContext = { container, sessions }
  app.post('/v1/invites/redeem', (request, reply) => postRedeem(context, request, reply))
  app.post<OrderRoute>('/v1/orders/:id/participants', (request, reply) =>
    postAddress(context, request, reply),
  )
  app.get<OrderRoute>('/v1/orders/:id/readiness', (request, reply) =>
    getReadiness(context, request, reply),
  )
  app.get<PlanBodyRoute>('/v1/orders/:id/plans/:variant', (request, reply) =>
    getPlanBody(context, request, reply),
  )
  app.post<ApprovalRoute>('/v1/plans/:hash/approvals', (request, reply) =>
    postApproval(context, request, reply),
  )
}
