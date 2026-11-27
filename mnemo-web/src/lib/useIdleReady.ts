import { useEffect, useState } from "react"

import { whenIdle } from "./idle"

/** False until the main thread has been idle once after mount. Tests get true at once. */
export function useIdleReady(): boolean {
  const [ready, setReady] = useState(import.meta.env.MODE === "test")
  useEffect(() => {
    if (ready) return
    return whenIdle(() => setReady(true))
  }, [ready])
  return ready
}
