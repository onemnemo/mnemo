import { create } from "zustand"

import { getSettingValue } from "@/settings/store"

// Mirrors Mnemo.Core ToastType. Each maps to a --toast-accent-* / --toast-icon-badge-*
// token pair in the theme (see ToastHost).
export type ToastType = "info" | "success" | "warning" | "action" | "progress"

export interface ToastAction {
  label: string
  onClick: () => void
  /** Dismiss the toast after the handler runs (default true). */
  dismissAfter?: boolean
}

export interface ToastOptions {
  description?: string
  /** Milliseconds before auto-dismiss; 0 keeps it until dismissed. Default 5000. */
  durationMs?: number
  primary?: ToastAction
  secondary?: ToastAction
  /** Fired only on explicit user dismiss (the x control), not auto-dismiss or actions. */
  onDismissed?: () => void
}

export interface ToastUpdate {
  type?: ToastType
  title?: string
  description?: string | null
  durationMs?: number
  primary?: ToastAction | null
  secondary?: ToastAction | null
  onDismissed?: (() => void) | null
}

export interface Toast extends ToastOptions {
  id: string
  type: ToastType
  title: string
  durationMs: number
  createdAt: number
  revision: number
}

const MAX_VISIBLE = 6
const DEFAULT_DURATION_MS = 5000

function updateOptional<T>(current: T | undefined, next: T | null | undefined): T | undefined {
  return next === undefined ? current : (next ?? undefined)
}

function updateDuration(current: Toast, type: ToastType, requested: number | undefined): number {
  if (requested !== undefined) return requested
  if (type === "progress") return 0
  if (current.type === "progress") return DEFAULT_DURATION_MS
  return current.durationMs
}

interface ToastState {
  toasts: Toast[]
  spawn: (type: ToastType, title: string, options?: ToastOptions) => string
  update: (id: string, patch: ToastUpdate) => void
  dismiss: (id: string) => void
  discard: (id: string) => void
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  spawn: (type, title, options = {}) => {
    const id = crypto.randomUUID()
    const toast: Toast = {
      ...options,
      id,
      type,
      title,
      durationMs: options.durationMs ?? DEFAULT_DURATION_MS,
      createdAt: Date.now(),
      revision: 0,
    }
    const showPopup = getSettingValue("App.EnableToasts", true)
    // Keep the newest MAX_VISIBLE on screen.
    set((state) => ({ toasts: showPopup ? [...state.toasts, toast].slice(-MAX_VISIBLE) : state.toasts }))
    return id
  },
  update: (id, patch) =>
    set((state) => ({
      toasts: state.toasts.map((current) => {
        if (current.id !== id) return current
        const type = patch.type ?? current.type
        return {
          ...current,
          type,
          title: patch.title ?? current.title,
          description: updateOptional(current.description, patch.description),
          durationMs: updateDuration(current, type, patch.durationMs),
          primary: updateOptional(current.primary, patch.primary),
          secondary: updateOptional(current.secondary, patch.secondary),
          onDismissed: updateOptional(current.onDismissed, patch.onDismissed),
          revision: current.revision + 1,
        }
      }),
    })),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  discard: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}))

type ProgressToastOptions = Omit<ToastOptions, "durationMs">

/** Convenience API: `toast.success("Saved")`, `toast.progress("Exporting")`. */
export const toast = {
  info: (title: string, options?: ToastOptions) => useToastStore.getState().spawn("info", title, options),
  success: (title: string, options?: ToastOptions) => useToastStore.getState().spawn("success", title, options),
  warning: (title: string, options?: ToastOptions) => useToastStore.getState().spawn("warning", title, options),
  action: (title: string, options?: ToastOptions) => useToastStore.getState().spawn("action", title, options),
  progress: (title: string, options?: ProgressToastOptions) =>
    useToastStore.getState().spawn("progress", title, { ...options, durationMs: 0 }),
  update: (id: string, patch: ToastUpdate) => useToastStore.getState().update(id, patch),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
  discard: (id: string) => useToastStore.getState().discard(id),
}
