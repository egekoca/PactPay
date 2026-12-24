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
    if (result.ok) {
      const url = new URL(window.location.href)
      url.hash = new URLSearchParams({ room: result.value.orderId }).toString()
      window.history.replaceState(null, '', url)
      setRoom(result.value)
    } else setMessage(result.error.detail)
  }, [])

  useEffect(() => {
    if (initialCode) {
      void join(initialCode)
      return
    }
    const roomId = new URLSearchParams(window.location.hash.slice(1)).get('room')
    if (roomId && /^[a-f0-9-]{36}$/i.test(roomId)) {
      void api.readOrder(roomId).then((result) => {
        if (!result.ok) setMessage(result.error.detail)
        else if (result.value.viewerRole === 'participant' && result.value.viewerId) {
          const participantId = result.value.viewerId
          setRoom((current) => current ?? { orderId: roomId, participantId })
        }
      })
    }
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
