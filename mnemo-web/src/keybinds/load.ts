import type { Keybind } from "./types"

const INITIAL_RETRY_MS = 1000
const MAX_RETRY_MS = 15000

// Shortcuts do nothing without the list, so a failed load keeps retrying until one succeeds.
export function loadKeybinds(
  fetchKeybinds: () => Promise<Keybind[]>,
  apply: (keybinds: Keybind[]) => void,
): () => void {
  let retryMs = INITIAL_RETRY_MS
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  function attempt(): void {
    fetchKeybinds().then(
      (keybinds) => {
        if (!disposed) apply(keybinds)
      },
      () => {
        if (disposed) return
        retryTimer = setTimeout(attempt, retryMs)
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS)
      },
    )
  }

  attempt()
  return () => {
    disposed = true
    clearTimeout(retryTimer)
  }
}
