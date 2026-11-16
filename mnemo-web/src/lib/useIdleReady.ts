import { useEffect, useState } from "react"

const GRACE_MS = 2000

/** False until the main thread has been idle once after mount. Tests get true at once. */
export function useIdleReady(): boolean {
  const [ready, setReady] = useState(import.meta.env.MODE === "test")
  useEffect(() => {
    if (ready) return
    const arrive = () => setReady(true)
    if (typeof requestIdleCallback !== "function") {
      const timer = setTimeout(arrive, GRACE_MS)
      return () => clearTimeout(timer)
    }
    const handle = requestIdleCallback(arrive, { timeout: GRACE_MS })
    return () => cancelIdleCallback(handle)
  }, [ready])
  return ready
}
