/**
 * What a key does on an active cell that is not being edited, by the property's type. Pure. Moving
 * between cells and the title column stay with `grid-keys.ts`; this covers the other cells' editors.
 */

import { specOf } from "../model/registry"
import type { Property } from "../model/schema"

/** How a cell of this type opens for editing. */
export type CellEditKind = "field" | "menu" | "date" | "toggle" | "none"

const FIELD_TYPES = new Set(["text", "number", "url", "email", "phone"])
const MENU_TYPES = new Set(["select", "multi", "status"])
const LINK_TYPES = new Set(["url", "email", "phone"])

export function editKindOf(property: Property | undefined): CellEditKind {
  const type = property?.type
  if (property === undefined || specOf(type) === null) return "none"
  if (type !== undefined && FIELD_TYPES.has(type)) return "field"
  if (type !== undefined && MENU_TYPES.has(type)) return "menu"
  if (type === "date") return "date"
  if (type === "check") return "toggle"
  return "none"
}

export type CellKeyAction =
  /** `seed` is the typed character the editor starts from, or null to start from the stored value. */
  | { readonly kind: "edit"; readonly seed: string | null }
  | { readonly kind: "toggle" }
  | { readonly kind: "clear" }
  | { readonly kind: "follow" }
  | { readonly kind: "undo" }

export interface CellKeyInput {
  readonly key: string
  readonly shift: boolean
  /** Ctrl, or Cmd on a Mac. */
  readonly primary: boolean
  /** Alt, or Ctrl on a Mac. */
  readonly other: boolean
}

/**
 * The action for a key on an active, idle cell, or null when the key is not this file's (arrows, Tab,
 * Escape, Ctrl+Return and the title column stay with the grid's own keys). Ctrl+Z undoes on any cell.
 */
export function cellKeyAction(property: Property | undefined, input: CellKeyInput, editable: boolean): CellKeyAction | null {
  if (input.other) return null
  // Following a link reads the cell, so it works where the table is read only.
  if (input.key === "Enter" && input.shift && !input.primary && property?.type !== undefined && LINK_TYPES.has(property.type)) return { kind: "follow" }
  if (!editable) return null
  if (input.primary) return input.key.toLowerCase() === "z" && !input.shift ? { kind: "undo" } : null
  const kind = editKindOf(property)
  const { key } = input
  // F2 opens a cell as Return does, the title too, as in a spreadsheet.
  if (key === "F2" && !input.shift) return property?.type === "title" || kind === "field" || kind === "menu" || kind === "date" ? { kind: "edit", seed: null } : null
  if (property?.type === "title") return null
  if (key === "Enter") {
    if (input.shift) return null
    if (kind === "toggle") return { kind: "toggle" }
    return kind === "none" ? null : { kind: "edit", seed: null }
  }
  if (key === " " && kind === "toggle") return { kind: "toggle" }
  if (key === "Delete" || key === "Backspace") return kind === "none" ? null : { kind: "clear" }
  if (key.length === 1 && key !== " " && (kind === "field" || kind === "menu" || kind === "date")) return { kind: "edit", seed: key }
  return null
}
