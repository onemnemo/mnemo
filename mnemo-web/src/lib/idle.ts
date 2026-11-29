const IDLE_GRACE_MS = 2000

interface IdleOptions {
  timeoutMs?: number
  fallbackMs?: number
}

export function whenIdle(run: () => void, { timeoutMs = IDLE_GRACE_MS, fallbackMs = timeoutMs }: IdleOptions = {}): () => void {
  // Some engines lack requestIdleCallback. A timer stands in for it.
  if (typeof requestIdleCallback !== "function") {
    const timer = setTimeout(run, fallbackMs)
    return () => clearTimeout(timer)
  }

  const handle = requestIdleCallback(run, { timeout: timeoutMs })
  return () => cancelIdleCallback(handle)
}
