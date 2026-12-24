import { useEffect, useState } from 'react'

const readNow = () => Math.floor(Date.now() / 1000)

export function useNowSeconds(): number {
  const [now, setNow] = useState(readNow)
  useEffect(() => {
    const timer = setInterval(() => setNow(readNow()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}
