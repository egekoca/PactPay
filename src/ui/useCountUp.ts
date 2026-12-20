import { useEffect, useRef, useState } from 'react'

const steps = 24

// Counts the integer part up to the target while the exact decimal string stays the source of
// truth. Money is never computed here, only animated towards a value already decided elsewhere.
export function useCountUp(target: string, durationMs = 520): string {
  const [shown, setShown] = useState(target)
  const previous = useRef(target)

  useEffect(() => {
    if (previous.current === target) return undefined
    previous.current = target
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(target)
      return undefined
    }
    const [whole = '0', fraction = ''] = target.split('.')
    const end = Number(whole)
    if (!Number.isFinite(end) || end === 0) {
      setShown(target)
      return undefined
    }
    let step = 0
    const timer = setInterval(() => {
      step += 1
      const eased = 1 - (1 - step / steps) ** 3
      const value = Math.round(end * eased)
      setShown(fraction ? `${value}.${fraction}` : String(value))
      if (step >= steps) {
        clearInterval(timer)
        setShown(target)
      }
    }, durationMs / steps)
    return () => clearInterval(timer)
  }, [target, durationMs])

  return shown
}
