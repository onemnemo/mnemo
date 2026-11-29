import { ApiError } from "@/api/client"
import { postInboxReport } from "@/inbox/api"
import type { ReportKind } from "@/inbox/types"

import { toast, type ToastOptions } from "./toast"

export interface ReportOptions extends ToastOptions {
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

// The inbox row is written even when the toast is hidden so no error is lost.
export function reportError(kind: ReportKind, title: string, options: ReportOptions = {}): void {
  const { detail, ...toastOptions } = options
  try {
    toast.warning(title, toastOptions)
  } catch {
    // The inbox row is the record so a toast fault must not stop it.
  }

  try {
    if (!shouldPost(`${kind}|${title}`, Date.now())) return
    const text = detail ?? options.description
    void postInboxReport({
      kind,
      title: clip(title, MAX_TITLE),
      detail: text ? clip(text, MAX_DETAIL) : null,
    }).catch(() => undefined)
  } catch {
    // Reporting must never raise a second error.
  }
}

// Messages can hold paths so only the category is recorded.
export function errorText(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.code ?? `HTTP ${String(error.status)}`
  return error instanceof Error && error.name ? error.name : undefined
}

export function resetReportErrorForTests(): void {
  recent.clear()
}
