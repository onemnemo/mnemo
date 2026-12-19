import { matchQuery, MutationCache, QueryClient } from "@tanstack/react-query"

import { waitForMutations } from "@/app/running-mutations"
import { onShutdown } from "@/app/shutdown"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { dropBuiltWhenReadIsRemoved } from "@/notes/edit/built-note-cache"
import { errorText, reportError } from "@/stores/report-error"

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      silentError?: boolean
    }
  }
}

// Requests go to the host on this computer. By default they would wait while the computer is offline.
const networkMode = "always"

// No competing window in a desktop webview so a refetch on focus would only waste requests.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: { networkMode },
  },
  // A failed write is otherwise silent. silentError opts out where a specific toast already shows.
  mutationCache: new MutationCache({
    onError: (error, _variables, _onMutateResult, mutation) => {
      if (mutation.meta?.silentError) return
      console.error("[app] a mutation failed", error)
      const t = createTranslate(useI18nStore.getState().bundle)
      reportError("error", t("App", "MutationErrorTitle"), { detail: errorText(error) })
    },
  }),
})

// Reads that a page skips while they are fresh. A stale copy of one would be shown without a request.
const GUARDED_READS = [["notes", "note"], ["flashcards", "deck"], ["mindmap", "map"], ["library"]] as const

/**
 * Invalidating an unwatched read only marks it stale. A read already in flight may have started
 * before the write and would mark the old answer fresh. It is cancelled and marked stale again.
 */
export function dropReadsOvertakenByWrites(client: QueryClient): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "invalidate") return
    const query = event.query
    // A paused read counts too because it still finishes once the window is visible again.
    if (query.state.fetchStatus === "idle" || query.getObserversCount() > 0) return
    if (!GUARDED_READS.some((queryKey) => matchQuery({ queryKey }, query))) return
    // Reverting restores the state from before the read. That state has no stale mark yet.
    void query.cancel({ revert: true })
    query.invalidate()
  })
}

dropReadsOvertakenByWrites(queryClient)
dropBuiltWhenReadIsRemoved(queryClient)
onShutdown(() => waitForMutations(queryClient))
