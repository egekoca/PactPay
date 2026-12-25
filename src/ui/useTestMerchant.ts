import { useState } from 'react'
import type { OpenTestMerchant, TestMerchant } from '../contracts/trial.ts'

export function useTestMerchant(open: OpenTestMerchant, onReady: (address: string) => void) {
  // An earlier account may still have to sign the refund of an open order.
  const [merchants, setMerchants] = useState<readonly TestMerchant[]>([])
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle')
  const start = async () => {
    setState('opening')
    const opened = await open()
    setState(opened ? 'idle' : 'failed')
    if (!opened) return
    setMerchants((current) => [...current, opened])
    onReady(opened.address)
  }
  const walletFor = (address: string | undefined) =>
    merchants.find((merchant) => merchant.address === address)?.wallet
  return { walletFor, state, start: () => void start() }
}
