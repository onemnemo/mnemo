import { MutationCache, QueryClient } from "@tanstack/react-query"

import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { errorText, reportError } from "@/stores/report-error"

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      silentError?: boolean
    }
  }
}

// No competing window in a desktop webview so a refetch on focus would only waste requests.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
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
