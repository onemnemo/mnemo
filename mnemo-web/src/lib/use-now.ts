import { useEffect, useState } from "react"

/** The current time. Read on every render and at least every `everyMs` to keep dates right on a page left open. */
export function useNow(everyMs: number): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return Date.now()
}
