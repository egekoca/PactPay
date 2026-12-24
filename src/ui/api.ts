import { problemSchema } from '../contracts/problem.ts'
import type { OrderView } from '../contracts/view.ts'
import { orderViewSchema } from '../contracts/view.ts'

export type ApiFailure = Readonly<{ code: string; detail: string; status: number }>
export type ApiResult<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: ApiFailure }>

export type PlanBody = Readonly<{
  variant: 'A' | 'B'
  bodyHash: string
  unsignedXdr: string
  yourTargetAmount: string
  yourSourceMaxAmount: string | null
  yourReferenceAmount: string | null
  networkPassphrase: string
}>

async function send<T>(
  seat: string | undefined,
  path: string,
  init: RequestInit,
  read: (value: unknown) => T,
): Promise<ApiResult<T>> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers: { ...init.headers, ...(seat ? { 'x-pactpay-seat': seat } : {}) },
    })
  } catch {
    return { ok: false, error: { code: 'offline', detail: 'the server is unreachable', status: 0 } }
  }
  const raw = await response.text()
  const parsed: unknown = raw ? JSON.parse(raw) : {}
  if (!response.ok) {
    const problem = problemSchema.safeParse(parsed)
    return {
      ok: false,
      error: problem.success
        ? { code: problem.data.code, detail: problem.data.detail, status: response.status }
        : { code: 'unknown', detail: 'unexpected response', status: response.status },
    }
  }
  return { ok: true, value: read(parsed) }
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

type CreatedOrder = Readonly<{
  orderId: string
  invites: { participantId: string; code: string }[]
  // Present for an open Testnet merchant, who funds the order's own fee channel.
  channel?: string
}>

export function createApi(seat?: string) {
  const call = <T>(path: string, init: RequestInit, read: (value: unknown) => T) =>
    send(seat, path, init, read)
  return {
    readOrder: (orderId: string) =>
      call(`/v1/orders/${orderId}`, { method: 'GET' }, (value) => orderViewSchema.parse(value)),
    redeemInvite: (code: string) =>
      call<{ orderId: string; participantId: string }>(
        '/v1/invites/redeem',
        json({ code }),
        (value) => value as { orderId: string; participantId: string },
      ),
    bindAddress: (orderId: string, address: string) =>
      call(`/v1/orders/${orderId}/participants`, json({ address }), () => true),
    readPlan: (orderId: string, variant: 'A' | 'B') =>
      call(
        `/v1/orders/${orderId}/plans/${variant}`,
        { method: 'GET' },
        (value) => value as PlanBody,
      ),
    approve: (bodyHash: string, participantId: string, variant: 'A' | 'B', signedXdr: string) =>
      call(
        `/v1/plans/${bodyHash}/approvals`,
        json({ participantId, variant, signedXdr }),
        (value) => value as { signedCount: number; required: number },
      ),
    readDemo: () =>
      call<{ orderId: string | null }>(
        '/v1/demo',
        { method: 'GET' },
        (value) => value as { orderId: string | null },
      ),
    openTestSession: () => call('/v1/merchant/test-session', json({}), () => true),
    merchantSession: (key: string) => call('/v1/merchant/session', json({ key }), () => true),
    createOrder: (body: unknown) =>
      call<CreatedOrder>('/v1/orders', json(body), (value) => value as CreatedOrder),
    openAttempt: (orderId: string) =>
      call(`/v1/orders/${orderId}/attempts`, json({}), (value) => value as { attemptId: string }),
    release: (
      orderId: string,
      request: { variant: 'A' } | { variant: 'B'; inventoryConfirmedFor: string },
    ) => call(`/v1/orders/${orderId}/release`, json(request), () => true),
    reconcile: (orderId: string) =>
      call(`/v1/orders/${orderId}/reconcile`, json({}), (value) => value as { stage: string }),
  }
}

export const api = createApi()

export type OrderStream = Readonly<{ close: () => void }>

export function streamOrder(orderId: string, onOrder: (order: OrderView) => void): OrderStream {
  const source = new EventSource(`/v1/orders/${orderId}/events`)
  source.addEventListener('order.updated', (event) => {
    const payload: unknown = JSON.parse((event as MessageEvent<string>).data)
    const parsed = orderViewSchema.safeParse((payload as { order?: unknown }).order)
    if (parsed.success) onOrder(parsed.data)
  })
  return { close: () => source.close() }
}
