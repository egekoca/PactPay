import { useCallback, useEffect, useState } from 'react'
import type { PlanVariant } from '../contracts/order.ts'
import type { FundTestAccount } from '../contracts/trial.ts'
import type { Api } from './api.ts'

export type ReadinessScope = Readonly<{
  api: Api
  orderId: string
  address: string | undefined
  fundTestAccount: FundTestAccount
}>

// Tells a payer about a short balance as soon as the wallet connects, not when the merchant
// collects. An unknown answer warns about nothing.
export function useReadiness({ api, orderId, address, fundTestAccount }: ReadinessScope) {
  const [short, setShort] = useState<readonly PlanVariant[]>([])
  const [funding, setFunding] = useState<'idle' | 'running' | 'failed'>('idle')
  const check = useCallback(async () => {
    const result = await api.readReadiness(orderId)
    if (!result.ok) return
    const unpayable = result.value.plans.filter((plan) => !plan.payable)
    setShort(unpayable.map((plan) => plan.variant))
  }, [api, orderId])
  useEffect(() => {
    if (address) void check()
  }, [address, check])
  const fund = async () => {
    if (!address) return
    setFunding('running')
    setFunding((await fundTestAccount(address)) ? 'idle' : 'failed')
    await check()
  }
  return { short, funding, fund: () => void fund() }
}

export type ReadinessState = ReturnType<typeof useReadiness>
