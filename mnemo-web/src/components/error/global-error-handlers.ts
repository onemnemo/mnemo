import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { errorText, reportError } from "@/stores/report-error"

// Throttling stops a fault that repeats every frame from flooding the toast stack.
const TOAST_THROTTLE_MS = 4000
let lastToastAt = 0

function reportFault(message: string, detail: unknown): void {
  console.error(`[app] ${message}`, detail)

  const now = Date.now()
  if (now - lastToastAt < TOAST_THROTTLE_MS) return
  lastToastAt = now

  const t = createTranslate(useI18nStore.getState().bundle)
  reportError("error", t("App", "UnhandledFaultTitle"), { detail: errorText(detail) })
}

// Call once before the first render.
export function installGlobalErrorHandlers(): void {
  window.addEventListener("error", (event) => {
    // The browser measures again on the next frame, so nothing failed.
    if (event.message.startsWith("ResizeObserver loop")) return
    reportFault("an unhandled error was thrown", event.error ?? event.message)
  })
  window.addEventListener("unhandledrejection", (event) => {
    reportFault("a promise rejected without a handler", event.reason)
  })
}
