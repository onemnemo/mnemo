import type { Command } from "./commands"
import type { Scope } from "./types"

export type PaletteView = { kind: "search" } | { kind: "commands" } | { kind: "choose"; command: Command }

export type LeaveStep = "back-to-commands" | "back-to-search" | "clear-scope"

export function leaveStep(view: PaletteView, scope: Scope): LeaveStep | null {
  if (view.kind === "choose") return "back-to-commands"
  if (view.kind === "commands") return "back-to-search"
  return scope ? "clear-scope" : null
}

export function escapeStep(view: PaletteView, scope: Scope, pickerOpen: boolean): LeaveStep | "close-picker" | "close" {
  if (pickerOpen) return "close-picker"
  return leaveStep(view, scope) ?? "close"
}

export function backspaceStep(view: PaletteView, scope: Scope, query: string): LeaveStep | null {
  return query ? null : leaveStep(view, scope)
}

export function leadsIntoCommands(view: PaletteView, scope: Scope, previous: string, next: string): boolean {
  // A lone > also replaces whatever was selected.
  return view.kind === "search" && !scope && (next === ">" || (previous === "" && next.startsWith(">")))
}
