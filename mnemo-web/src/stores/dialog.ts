import { create } from "zustand"

// Requests queue so overlapping prompts do not stack.

interface BaseRequest {
  id: string
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
}

export interface ConfirmRequest extends BaseRequest {
  kind: "confirm"
  destructive: boolean
  initialFocus?: "confirm" | "cancel"
  /** Whether closing the dialog without a button answers null instead of false. */
  nullOnDismiss?: boolean
  resolve: (value: boolean | null) => void
}

export interface InputRequest extends BaseRequest {
  kind: "input"
  defaultValue: string
  placeholder?: string
  resolve: (value: string | null) => void
}

export type DialogRequest = ConfirmRequest | InputRequest

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  initialFocus?: "confirm" | "cancel"
}

export interface InputOptions {
  title: string
  message?: string
  defaultValue?: string
  placeholder?: string
  confirmLabel?: string
  cancelLabel?: string
}

interface DialogState {
  queue: DialogRequest[]
  confirm: (options: ConfirmOptions) => Promise<boolean>
  /** True for the confirm button and false for the cancel button. Null when the dialog is closed another way. */
  choose: (options: ConfirmOptions) => Promise<boolean | null>
  prompt: (options: InputOptions) => Promise<string | null>
  settle: (id: string, value: boolean | string | null) => void
}

function ask(set: (change: (state: DialogState) => Partial<DialogState>) => void, options: ConfirmOptions, nullOnDismiss: boolean): Promise<boolean | null> {
  return new Promise<boolean | null>((resolve) => {
    const request: ConfirmRequest = {
      kind: "confirm",
      id: crypto.randomUUID(),
      title: options.title,
      message: options.message,
      confirmLabel: options.confirmLabel ?? "Confirm",
      cancelLabel: options.cancelLabel ?? "Cancel",
      destructive: options.destructive ?? false,
      initialFocus: options.initialFocus,
      nullOnDismiss,
      resolve,
    }
    set((state) => ({ queue: [...state.queue, request] }))
  })
}

export const useDialogStore = create<DialogState>((set, get) => ({
  queue: [],
  confirm: async (options) => (await ask(set, options, false)) === true,
  choose: (options) => ask(set, options, true),
  prompt: (options) =>
    new Promise<string | null>((resolve) => {
      const request: InputRequest = {
        kind: "input",
        id: crypto.randomUUID(),
        title: options.title,
        message: options.message,
        defaultValue: options.defaultValue ?? "",
        placeholder: options.placeholder,
        confirmLabel: options.confirmLabel ?? "Save",
        cancelLabel: options.cancelLabel ?? "Cancel",
        resolve,
      }
      set((state) => ({ queue: [...state.queue, request] }))
    }),
  settle: (id, value) => {
    const request = get().queue.find((r) => r.id === id)
    if (!request) return
    if (request.kind === "confirm") request.resolve(value === null && request.nullOnDismiss ? null : value === true)
    else request.resolve(typeof value === "string" ? value : null)
    set((state) => ({ queue: state.queue.filter((r) => r.id !== id) }))
  },
}))

export const dialog = {
  confirm: (options: ConfirmOptions) => useDialogStore.getState().confirm(options),
  choose: (options: ConfirmOptions) => useDialogStore.getState().choose(options),
  prompt: (options: InputOptions) => useDialogStore.getState().prompt(options),
}
