import type { Command } from "./commands"
import type { Scope } from "./types"

export type PaletteView = { kind: "search" } | { kind: "commands" } | { kind: "choose"; command: Command }

export type LeaveStep = "back-to-commands" | "back-to-search" | "clear-scope"

/** The step that takes the token back out of the field, or null when there is no token. */
export function leaveStep(view: PaletteView, scope: Scope): LeaveStep | null {
  if (view.kind === "choose") return "back-to-commands"
  if (view.kind === "commands") return "back-to-search"
  return scope ? "clear-scope" : null
}

/** Escape peels one layer: an open picker, then the token, then the scope, then the palette itself. */
export function escapeStep(view: PaletteView, scope: Scope, pickerOpen: boolean): LeaveStep | "close-picker" | "close" {
  if (pickerOpen) return "close-picker"
  return leaveStep(view, scope) ?? "close"
}

/** Backspace in an empty field leaves the token the way Escape does, without ever closing. */
export function backspaceStep(view: PaletteView, scope: Scope, query: string): LeaveStep | null {
  return query ? null : leaveStep(view, scope)
}

/** Typing `>` as the first character of a search turns into the commands token. */
export function leadsIntoCommands(view: PaletteView, scope: Scope, previous: string, next: string): boolean {
  return view.kind === "search" && !scope && previous === "" && next.startsWith(">")
}
