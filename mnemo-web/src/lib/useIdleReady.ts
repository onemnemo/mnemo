import { useEffect, useState } from "react"

import { whenIdle } from "./idle"

// Tests start ready and do not wait for an idle callback.
export function useIdleReady(): boolean {
  const [ready, setReady] = useState(import.meta.env.MODE === "test")
  useEffect(() => {
    if (ready) return
    return whenIdle(() => setReady(true))
  }, [ready])
  return ready
}
