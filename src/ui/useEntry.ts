import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'

export type Room = Readonly<{ orderId: string; participantId: string }>
export type Entry = Readonly<{
  room: Room | undefined
  demoOrderId: string | undefined
  message: string
  join: (code: string) => void
  observe: () => void
}>

// How a visitor gets in: a single use invite code, or the read only example order the server
// names. An observer carries no participant id, so no plan body is ever requested for them.
export function useEntry(initialCode: string | undefined): Entry {
  const [room, setRoom] = useState<Room | undefined>(undefined)
  const [demoOrderId, setDemoOrderId] = useState<string | undefined>(undefined)
  const [message, setMessage] = useState('')

  const join = useCallback(async (code: string) => {
    setMessage('')
    const result = await api.redeemInvite(code)
    if (result.ok)
      setRoom({ orderId: result.value.orderId, participantId: result.value.participantId })
    else setMessage(result.error.detail)
  }, [])

  useEffect(() => {
    if (initialCode) void join(initialCode)
    void api.readDemo().then((result) => {
      if (result.ok && result.value.orderId) setDemoOrderId(result.value.orderId)
    })
  }, [initialCode, join])

  return {
    room,
    demoOrderId,
    message,
    join: (code) => void join(code),
    observe: () => {
      if (demoOrderId) setRoom({ orderId: demoOrderId, participantId: '' })
    },
  }
}
