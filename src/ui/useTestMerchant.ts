import { useState } from 'react'
import type { OpenTestMerchant, TestMerchant } from '../contracts/trial.ts'

export function useTestMerchant(open: OpenTestMerchant, onReady: (address: string) => void) {
  const [merchant, setMerchant] = useState<TestMerchant>()
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle')
  const start = async () => {
    setState('opening')
    const opened = await open()
    setState(opened ? 'idle' : 'failed')
    if (!opened) return
    setMerchant(opened)
    onReady(opened.address)
  }
  return { merchant, state, start: () => void start() }
}
