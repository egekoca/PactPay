import { orderEventSchema } from '../contracts/events.ts'
import {
  type CreateOrderInput,
  createdOrderSchema,
  demoOrderSchema,
  membershipSchema,
  type PlanVariant,
  planBodySchema,
  readinessSchema,
  refundOfferSchema,
} from '../contracts/order.ts'
import { problemSchema } from '../contracts/problem.ts'
import { type OrderView, orderViewSchema } from '../contracts/view.ts'

export type ApiFailure = Readonly<{ code: string; detail: string; status: number }>
export type ApiResult<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: ApiFailure }>

// The shape every contract schema already has, so this module needs no schema package of its own.
type Reader<T> = Readonly<{
  safeParse: (value: unknown) => { success: true; data: T } | { success: false }
}>

// For calls whose answer the page does not use. The next order view carries the effect.
const acknowledged: Reader<true> = { safeParse: () => ({ success: true, data: true }) }

export function parseJson(raw: string): unknown {
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    // A proxy or the host can answer with an HTML page. No reader accepts undefined.
    return undefined
  }
}

async function send<T>(
  seat: string | undefined,
  path: string,
  init: RequestInit,
  reader: Reader<T>,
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
  const body = parseJson(await response.text())
  const { status } = response
  const unexpected = { code: 'unknown', detail: 'unexpected response', status }
  if (!response.ok) {
    const problem = problemSchema.safeParse(body)
    if (!problem.success) return { ok: false, error: unexpected }
    const { code, detail } = problem.data
    return { ok: false, error: { code, detail, status } }
  }
  const parsed = reader.safeParse(body)
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: unexpected }
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

const get: RequestInit = { method: 'GET' }

type ReleaseRequest = { variant: 'A' } | { variant: 'B'; inventoryConfirmedFor: string }

export type OrderStream = Readonly<{ close: () => void }>

function openStream(url: string, onOrder: (order: OrderView) => void): OrderStream {
  const source = new EventSource(url)
  source.addEventListener('order.updated', (event: MessageEvent<string>) => {
    const update = orderEventSchema.safeParse(parseJson(event.data))
    if (update.success) onOrder(update.data.order)
  })
  return { close: () => source.close() }
}

export function createApi(seat?: string) {
  const call = <T>(path: string, init: RequestInit, reader: Reader<T>) =>
    send(seat, path, init, reader)
  return {
    streamOrder: (orderId: string, onOrder: (order: OrderView) => void) =>
      openStream(`/v1/orders/${orderId}/events${seat ? `?seat=${seat}` : ''}`, onOrder),
    readOrder: (orderId: string) => call(`/v1/orders/${orderId}`, get, orderViewSchema),
    redeemInvite: (code: string) => call('/v1/invites/redeem', json({ code }), membershipSchema),
    bindAddress: (orderId: string, address: string) =>
      call(`/v1/orders/${orderId}/participants`, json({ address }), acknowledged),
    readReadiness: (orderId: string) =>
      call(`/v1/orders/${orderId}/readiness`, get, readinessSchema),
    readPlan: (orderId: string, variant: PlanVariant) =>
      call(`/v1/orders/${orderId}/plans/${variant}`, get, planBodySchema),
    approve: (bodyHash: string, participantId: string, variant: PlanVariant, signedXdr: string) =>
      call(
        `/v1/plans/${bodyHash}/approvals`,
        json({ participantId, variant, signedXdr }),
        acknowledged,
      ),
    readDemo: () => call('/v1/demo', get, demoOrderSchema),
    openTestSession: () => call('/v1/merchant/test-session', json({}), acknowledged),
    merchantSession: (key: string) => call('/v1/merchant/session', json({ key }), acknowledged),
    createOrder: (body: CreateOrderInput) => call('/v1/orders', json(body), createdOrderSchema),
    openAttempt: (orderId: string) =>
      call(`/v1/orders/${orderId}/attempts`, json({}), acknowledged),
    release: (orderId: string, request: ReleaseRequest) =>
      call(`/v1/orders/${orderId}/release`, json(request), acknowledged),
    reconcile: (orderId: string) => call(`/v1/orders/${orderId}/reconcile`, json({}), acknowledged),
    offerRefund: (orderId: string) =>
      call(`/v1/orders/${orderId}/refunds`, json({}), refundOfferSchema),
    submitRefund: (orderId: string, signedXdr: string) =>
      call(`/v1/orders/${orderId}/refunds`, json({ signedXdr }), acknowledged),
  }
}

export type Api = ReturnType<typeof createApi>
export const api: Api = createApi()
