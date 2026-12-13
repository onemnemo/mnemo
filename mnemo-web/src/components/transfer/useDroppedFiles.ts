import { useEffect, useRef } from "react"

// Hands over the files a dialog was opened with once it can read them.
export function useDroppedFiles<T>(dropped: readonly T[] | undefined, ready: boolean, add: (dropped: readonly T[]) => void): void {
  const latest = useRef(add)
  useEffect(() => {
    latest.current = add
  })

  useEffect(() => {
    if (!ready || !dropped?.length) return
    // Deferred so the StrictMode remount cancels the first run instead of queueing the files twice.
    const timer = window.setTimeout(() => latest.current(dropped), 0)
    return () => window.clearTimeout(timer)
  }, [dropped, ready])
}
