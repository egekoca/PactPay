import { useEffect, useState } from 'react'

// The brand guide fixes the top menu logo at 161x42 on desktop and 138x36 on narrow screens,
// so the size is chosen in code rather than by scaling the drawing.
export function useNarrowViewport(maxWidthPx = 800): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${maxWidthPx}px)`)
    const apply = () => setNarrow(query.matches)
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [maxWidthPx])
  return narrow
}
