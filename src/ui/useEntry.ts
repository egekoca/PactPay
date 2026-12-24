import { useCallback, useEffect, useState } from 'react'
import { type Api, api, createApi } from './api.ts'

export type Room = Readonly<{ api: Api; orderId: string; participantId: string }>
export type Entry = Readonly<{
  room: Room | undefined
  demoOrderId: string | undefined
  message: string
  join: (code: string) => void
  observe: () => void
}>

const seatPattern = /^[a-z]{1,12}$/

// Not a secret. It only names the HttpOnly cookie this room uses, so guests opened side by side in
// one browser do not sign each other out.
function newSeat(): string {
  const letters = crypto.getRandomValues(new Uint8Array(10))
  return Array.from(letters, (byte) => String.fromCharCode(97 + (byte % 26))).join('')
}

// How a visitor gets in: a single use invite code, or the read only example order the server
// names. An observer carries no participant id, so no plan body is ever requested for them.
export function useEntry(initialCode: string | undefined): Entry {
  const [room, setRoom] = useState<Room | undefined>(undefined)
  const [demoOrderId, setDemoOrderId] = useState<string | undefined>(undefined)
  const [message, setMessage] = useState('')

  const join = useCallback(async (code: string) => {
    setMessage('')
    const seat = newSeat()
    const seated = createApi(seat)
    const result = await seated.redeemInvite(code)
    if (result.ok) {
      const url = new URL(window.location.href)
      url.hash = new URLSearchParams({ room: result.value.orderId, seat }).toString()
      window.history.replaceState(null, '', url)
      setRoom({ api: seated, ...result.value })
    } else setMessage(result.error.detail)
  }, [])

  useEffect(() => {
    if (initialCode) {
      void join(initialCode)
      return
    }
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    const roomId = fragment.get('room')
    const seat = fragment.get('seat')
    const seated = seat && seatPattern.test(seat) ? createApi(seat) : api
    if (roomId && /^[a-f0-9-]{36}$/i.test(roomId)) {
      void seated.readOrder(roomId).then((result) => {
        if (!result.ok) setMessage(result.error.detail)
        else if (result.value.viewerRole === 'participant' && result.value.viewerId) {
          const participantId = result.value.viewerId
          setRoom((current) => current ?? { api: seated, orderId: roomId, participantId })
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
      if (demoOrderId) setRoom({ api, orderId: demoOrderId, participantId: '' })
    },
  }
}
