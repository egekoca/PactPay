import { useEffect, useState } from 'react'
import type { OrderView } from '../contracts/view.ts'
import type { Api } from './api.ts'

const pollMs = 6000

export function useOrderStream(api: Api, orderId: string | undefined): OrderView | undefined {
  const [order, setOrder] = useState<OrderView | undefined>(undefined)
  useEffect(() => {
    if (!orderId) return undefined
    let active = true
    const read = async () => {
      const result = await api.readOrder(orderId)
      if (active && result.ok) setOrder(result.value)
    }
    void read()
    // Every client reads the same server built view, so a refresh never loses a signature.
    const stream = api.streamOrder(orderId, (next) => {
      if (active) setOrder(next)
    })
    // A serverless host cuts a long stream at its time limit. Polling keeps the room correct
    // across those gaps, and the server view stays the only source either way.
    const timer = setInterval(() => void read(), pollMs)
    return () => {
      active = false
      clearInterval(timer)
      stream.close()
    }
  }, [api, orderId])
  return order
}
