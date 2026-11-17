import type { Command } from "./commands"
import type { Scope } from "./types"

export type PaletteView = { kind: "search" } | { kind: "commands" } | { kind: "choose"; command: Command }

export type EscapeStep = "close-picker" | "back-to-commands" | "back-to-search" | "clear-scope" | "close"

/** Escape peels one layer: an open picker, then the token, then the scope, then the palette itself. */
export function escapeStep(view: PaletteView, scope: Scope, pickerOpen: boolean): EscapeStep {
  if (pickerOpen) return "close-picker"
  if (view.kind === "choose") return "back-to-commands"
  if (view.kind === "commands") return "back-to-search"
  if (scope) return "clear-scope"
  return "close"
}

/** Backspace in an empty field leaves the token the way Escape does, without ever closing. */
export function backspaceStep(view: PaletteView, scope: Scope, query: string): "back-to-commands" | "back-to-search" | "clear-scope" | null {
  if (query) return null
  if (view.kind === "choose") return "back-to-commands"
  if (view.kind === "commands") return "back-to-search"
  return scope ? "clear-scope" : null
}

/** Typing `>` as the first character of a search turns into the commands token. */
export function leadsIntoCommands(view: PaletteView, scope: Scope, previous: string, next: string): boolean {
  return view.kind === "search" && !scope && previous === "" && next.startsWith(">")
}
