import { createContext } from "react"
import type { KeyboardEvent, MouseEvent } from "react"

import { isMac } from "@/keybinds/chord"

import type { TreeRow } from "./tree-model"

// A page drawn under its parent moves with it. It cannot be dragged or selected.
export function isPickable(row: TreeRow): boolean {
  return row.kind === "folder" || !row.item.parentNoteId
}

export function rangeKeys(rows: readonly TreeRow[], keys: readonly string[], from: string, to: string): string[] {
  const a = keys.indexOf(from)
  const b = keys.indexOf(to)
  if (b < 0) return []
  const start = a < 0 ? b : Math.min(a, b)
  return keys.slice(start, Math.max(a, b) + 1).filter((_, index) => isPickable(rows[start + index]))
}

// Rows are in tree order so everything deeper than a picked row is inside it.
export function resolvePicks(
  rows: readonly TreeRow[],
  keys: readonly string[],
  picked: ReadonlySet<string>,
): { outermost: TreeRow[]; covered: ReadonlySet<string> } {
  const outermost: TreeRow[] = []
  const covered = new Set<string>()
  let insideDepth = Infinity
  rows.forEach((row, index) => {
    const inside = row.depth > insideDepth
    if (!inside) insideDepth = Infinity
    if (!inside && !picked.has(keys[index])) return
    covered.add(keys[index])
    if (inside) return
    outermost.push(row)
    if (row.kind === "folder") insideDepth = row.depth
  })
  return { outermost, covered }
}

export function togglesPick(event: MouseEvent | KeyboardEvent): boolean {
  return isMac ? event.metaKey : event.ctrlKey
}

export interface TreePicks {
  // Includes the rows inside a picked row because they move with it.
  covered: ReadonlySet<string>
  // A row inside a picked row is not counted.
  count: number
  // True when the click changed the selection and must not open the row.
  click: (event: MouseEvent, key: string) => boolean
  toggle: (key: string) => void
  clear: () => void
  remove: () => void
}

export const TreePicksContext = createContext<TreePicks>({
  covered: new Set(),
  count: 0,
  click: () => false,
  toggle: () => {},
  clear: () => {},
  remove: () => {},
})
