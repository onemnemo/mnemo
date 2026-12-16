import { useEffect, useState } from "react"

/** The current time, read on every render and at least every `everyMs`, so a page left open keeps its dates right. */
export function useNow(everyMs: number): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return Date.now()
}
