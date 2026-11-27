/**
 * How long to let the main thread stay busy before running anyway.
 *
 * Long enough that deferred work loses to the shell's own work on a slow machine, short
 * enough that it still lands before someone has finished reading the page they arrived on.
 */
const IDLE_GRACE_MS = 2000

interface IdleOptions {
  /** The longest the idle callback may wait. */
  timeoutMs?: number
  /** The delay of the timer used where the engine has no idle callback. Defaults to `timeoutMs`. */
  fallbackMs?: number
}

/** Runs `run` once the main thread is idle, or after the timeout. Returns a function that cancels it. */
export function whenIdle(run: () => void, { timeoutMs = IDLE_GRACE_MS, fallbackMs = timeoutMs }: IdleOptions = {}): () => void {
  // requestIdleCallback is missing in some engines, and a timer is a coarser stand-in for "quiet".
  if (typeof requestIdleCallback !== "function") {
    const timer = setTimeout(run, fallbackMs)
    return () => clearTimeout(timer)
  }

  const handle = requestIdleCallback(run, { timeout: timeoutMs })
  return () => cancelIdleCallback(handle)
}
