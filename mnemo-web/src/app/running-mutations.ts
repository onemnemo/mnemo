import type { QueryClient } from "@tanstack/react-query"

import { participantDeadlineMs, shutdownTimeLeftMs } from "@/app/shutdown"

/** Resolves when no mutation is running or when the time for saving before a close is up. */
export function waitForMutations(client: QueryClient): Promise<void> {
  return new Promise((resolve) => {
    let recheck: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      clearTimeout(limit)
      clearTimeout(recheck)
      unsubscribe()
      resolve()
    }
    // A finished mutation can start the next one so an idle client is checked again a moment later.
    const check = () => {
      clearTimeout(recheck)
      if (client.isMutating() > 0) return
      recheck = setTimeout(() => {
        if (client.isMutating() === 0) finish()
      }, 0)
    }
    const unsubscribe = client.getMutationCache().subscribe(check)
    // An update restart saves without a deadline of its own.
    const limit = setTimeout(() => {
      console.error("[shutdown] gave up waiting for a write")
      finish()
    }, Math.min(shutdownTimeLeftMs(), participantDeadlineMs))
    check()
  })
}
