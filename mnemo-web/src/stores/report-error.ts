import { ApiError, apiSend } from "@/api/client"

import { toast, type ToastOptions } from "./toast"

/** The kinds the host accepts at POST /api/inbox. */
export type ReportKind =
  | "restore-failed"
  | "layout-save-failed"
  | "legacy-install"
  | "error"

export interface ReportOptions extends ToastOptions {
  /** What the inbox row carries. Defaults to the toast description. */
  detail?: string
}

const DEDUPE_MS = 30_000
const MAX_TITLE = 120
const MAX_DETAIL = 500
const recent = new Map<string, number>()

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text
}

function shouldPost(key: string, now: number): boolean {
  for (const [other, at] of recent) if (now - at >= DEDUPE_MS) recent.delete(other)
  if (recent.has(key)) return false
  recent.set(key, now)
  return true
}

/**
 * Shows the error toast, which the toasts setting may hide, and always records an inbox row so
 * the error is not lost. The row write is fire and forget and never throws.
 */
export function reportError(kind: ReportKind, title: string, options: ReportOptions = {}): void {
  const { detail, ...toastOptions } = options
  try {
    toast.warning(title, toastOptions)
  } catch {
    // The inbox row below is the record, so a toast fault must not stop it.
  }

  try {
    if (!shouldPost(`${kind}|${title}`, Date.now())) return
    const text = detail ?? options.description
    const body = JSON.stringify({
      kind,
      title: clip(title, MAX_TITLE),
      detail: text ? clip(text, MAX_DETAIL) : null,
    })
    void apiSend("/inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(
      () => undefined,
    )
  } catch {
    // Reporting is best effort and must never raise a second error.
  }
}

/** The category of a thrown value for an inbox row's detail. Messages can hold paths, so they stay in the console. */
export function errorText(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.code ?? `HTTP ${String(error.status)}`
  return error instanceof Error && error.name ? error.name : undefined
}

/** Test seam: forgets what was reported so a test starts clean. */
export function resetReportErrorForTests(): void {
  recent.clear()
}
