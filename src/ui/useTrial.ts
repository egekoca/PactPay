import { useCallback, useEffect, useRef, useState } from 'react'
import type { PlanVariant } from '../contracts/order.ts'
import {
  type OpenTrialWallets,
  type TrialBalances,
  type TrialGuest,
  type TrialWallets,
  trialGuests,
} from '../contracts/trial.ts'
import type { OrderView } from '../contracts/view.ts'
import { type ApiResult, createApi } from './api.ts'
import type { Phrases } from './copy.ts'
import { defaultDraft, toOrder } from './orderDraft.ts'
import { refundOrder } from './refundOrder.ts'

export type TrialStep = 'idle' | 'wallets' | 'accounts' | 'guests' | 'plans' | 'ready'
export type TrialFault = 'network' | 'server' | 'body'

const merchantApi = createApi('merchant')
const guestApis = {
  ege: createApi('ege'),
  emir: createApi('emir'),
  deniz: createApi('deniz'),
} as const
const guestNames = { ege: 'Ege', emir: 'Emir', deniz: 'Deniz' } as const
const pollMs = 3000

class TrialError extends Error {
  readonly fault: TrialFault
  constructor(fault: TrialFault, detail = '') {
    super(detail)
    this.fault = fault
  }
}

function unwrap<T>(result: ApiResult<T>): T {
  if (result.ok) return result.value
  throw new TrialError('server', result.error.detail)
}

async function joinGuests(
  orderId: string,
  invites: readonly Readonly<{ participantId: string; code: string }>[],
  wallets: TrialWallets,
) {
  await Promise.all(
    trialGuests.map(async (guest) => {
      const invite = invites.find((entry) => entry.participantId === guest)
      if (!invite) throw new TrialError('server')
      unwrap(await guestApis[guest].redeemInvite(invite.code))
      unwrap(await guestApis[guest].bindAddress(orderId, wallets.guests[guest]))
    }),
  )
}

async function buildTrial(
  scenario: PlanVariant,
  openWallets: OpenTrialWallets,
  onStep: (step: TrialStep) => void,
) {
  onStep('wallets')
  const [wallets, session] = await Promise.all([openWallets(), merchantApi.openTestSession()])
  unwrap(session)
  const draft = {
    ...defaultDraft,
    destination: wallets.merchant,
    issuer: wallets.issuer,
    assetCode: 'PPUSD',
    guests: trialGuests.map((id) => ({ id, name: guestNames[id] })),
    leaverId: 'deniz',
    // The backup trial uses the shortest main window so nobody waits long for it to lapse.
    mainWindowSeconds: scenario === 'B' ? 60 : 900,
  }
  const order = toOrder(draft, `LISBON-${Date.now().toString(36).toUpperCase()}`)
  if (!order) throw new TrialError('server')
  const created = unwrap(await merchantApi.createOrder(order))
  if (!created.channel) throw new TrialError('server')
  onStep('accounts')
  if ((await wallets.prepare(created.channel)) !== 'ready') throw new TrialError('network')
  onStep('guests')
  await joinGuests(created.orderId, created.invites, wallets)
  onStep('plans')
  unwrap(await merchantApi.openAttempt(created.orderId))
  return { wallets, orderId: created.orderId }
}

async function signAs(
  wallets: TrialWallets,
  order: OrderView,
  guest: TrialGuest,
  variant: PlanVariant,
) {
  const shown = order.plans.find((plan) => plan.variant === variant)?.bodyHash
  const body = unwrap(await guestApis[guest].readPlan(order.id, variant))
  if (!shown || body.bodyHash !== shown) throw new TrialError('body')
  const signedXdr = wallets.sign(guest, body.unsignedXdr, shown)
  if (!signedXdr) throw new TrialError('body')
  unwrap(await guestApis[guest].approve(shown, guest, variant, signedXdr))
}

function useTrialOrder(orderId: string | undefined, wallets: TrialWallets | undefined) {
  const [order, setOrder] = useState<OrderView>()
  const [balances, setBalances] = useState<TrialBalances>()
  const refresh = useCallback(async () => {
    if (!orderId) return
    const result = await merchantApi.readOrder(orderId)
    if (result.ok) setOrder(result.value)
  }, [orderId])
  useEffect(() => {
    setOrder(undefined)
    void refresh()
    const timer = setInterval(() => void refresh(), pollMs)
    return () => clearInterval(timer)
  }, [refresh])
  const paid = order?.status === 'PAID'
  const refunded = order?.refund?.state === 'CONFIRMED'
  useEffect(() => {
    if (!wallets || !orderId) return undefined
    let active = true
    void wallets.balances().then((next) => {
      // Horizon can trail the ledger for a moment, so a paid order waits for its credit.
      const settled = !paid || refunded || Number(next?.merchant) > 0
      if (active && next && settled) setBalances(next)
    })
    return () => {
      active = false
    }
  }, [orderId, paid, refunded, wallets])
  return { order, balances, refresh }
}

type Trial = Awaited<ReturnType<typeof buildTrial>>
type Fault = Readonly<{ kind: TrialFault; detail: string }>

function useRunner(refresh: () => Promise<void>, onFault: () => void) {
  const [fault, setFault] = useState<Fault>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = async (work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setFault(undefined)
    try {
      await work()
    } catch (error) {
      if (!(error instanceof TrialError)) throw error
      setFault({ kind: error.fault, detail: error.message })
      onFault()
    } finally {
      running.current = false
      setBusy(false)
      await refresh()
    }
  }
  return { fault, busy, run }
}

async function collect(trial: Trial, order: OrderView, variant: PlanVariant) {
  const backup = order.plans.find((plan) => plan.variant === 'B')?.bodyHash
  if (!backup) throw new TrialError('body')
  return merchantApi.release(
    trial.orderId,
    variant === 'A' ? { variant } : { variant, inventoryConfirmedFor: backup },
  )
}

type Act = (work: (open: Trial, shown: OrderView) => Promise<void>) => void

function trialActions(
  act: Act,
  scenario: PlanVariant,
  onRefusal: (refusal: string) => void,
  phrases: Phrases,
) {
  return {
    sign: (guest: TrialGuest) => act((open, shown) => signAs(open.wallets, shown, guest, scenario)),
    release: () =>
      act(async (open, shown) => {
        unwrap(await collect(open, shown, scenario))
      }),
    collectAgain: () =>
      act(async (open, shown) => {
        const result = await collect(open, shown, 'B')
        if (result.ok) throw new TrialError('server', 'second collection was accepted')
        onRefusal(`${result.error.status} ${result.error.detail}`)
      }),
    reconcile: () =>
      act(async (open) => {
        unwrap(await merchantApi.reconcile(open.orderId))
      }),
    refund: () =>
      act(async (open, order) => {
        const wallet = open.wallets.merchantWallet
        const problem = await refundOrder({ api: merchantApi, wallet, order, phrases })
        if (problem) throw new TrialError('server', problem)
      }),
  }
}

export function useTrial(openWallets: OpenTrialWallets, phrases: Phrases) {
  const [step, setStep] = useState<TrialStep>('idle')
  const [scenario, setScenario] = useState<PlanVariant>('A')
  const [trial, setTrial] = useState<Trial>()
  const [refusal, setRefusal] = useState('')
  const { order, balances, refresh } = useTrialOrder(trial?.orderId, trial?.wallets)
  const { fault, busy, run } = useRunner(refresh, () =>
    setStep((current) => (current === 'ready' ? current : 'idle')),
  )
  const act: Act = (work) =>
    void run(async () => {
      if (trial && order) await work(trial, order)
    })
  const start = (next: PlanVariant) =>
    void run(async () => {
      setScenario(next)
      setRefusal('')
      setTrial(undefined)
      setTrial(await buildTrial(next, openWallets, setStep))
      setStep('ready')
    })
  return {
    step,
    scenario,
    order,
    balances,
    fault,
    refusal,
    busy,
    start,
    reset: () => {
      setTrial(undefined)
      setStep('idle')
    },
    ...trialActions(act, scenario, setRefusal, phrases),
  }
}

export type TrialState = ReturnType<typeof useTrial>
