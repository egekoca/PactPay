import { useEffect, useState } from 'react'
import type { OrderView } from '../contracts/view.ts'
import { api, streamOrder } from './api.ts'

export function useOrderStream(orderId: string | undefined): OrderView | undefined {
  const [order, setOrder] = useState<OrderView | undefined>(undefined)
  useEffect(() => {
    if (!orderId) return undefined
    let active = true
    void api.readOrder(orderId).then((result) => {
      if (active && result.ok) setOrder(result.value)
    })
    // Every client reads the same server built view, so a refresh never loses a signature.
    const stream = streamOrder(orderId, (next) => {
      if (active) setOrder(next)
    })
    return () => {
      active = false
      stream.close()
    }
  }, [orderId])
  return order
}
