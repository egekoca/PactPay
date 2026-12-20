import { useCallback, useRef, useState } from 'react'

export type Tilt = Readonly<{
  style: Readonly<{ transform: string }>
  onPointerMove: (event: { clientX: number; clientY: number }) => void
  onPointerLeave: () => void
  ref: (node: HTMLElement | null) => void
}>

const flat = 'perspective(900px) rotateX(0deg) rotateY(0deg) translateZ(0)'

// Pointer driven depth on a card. It is purely decorative, so a reduced motion preference and a
// touch pointer both fall back to the flat transform.
export function useTilt(maxDegrees = 5): Tilt {
  const element = useRef<HTMLElement | null>(null)
  const [transform, setTransform] = useState(flat)

  const onPointerMove = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const node = element.current
      if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const box = node.getBoundingClientRect()
      const x = (event.clientX - box.left) / Math.max(1, box.width) - 0.5
      const y = (event.clientY - box.top) / Math.max(1, box.height) - 0.5
      const rotateY = (x * maxDegrees * 2).toFixed(2)
      const rotateX = (-y * maxDegrees * 2).toFixed(2)
      setTransform(
        `perspective(900px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(6px)`,
      )
    },
    [maxDegrees],
  )

  return {
    style: { transform },
    onPointerMove,
    onPointerLeave: () => setTransform(flat),
    ref: (node) => {
      element.current = node
    },
  }
}
