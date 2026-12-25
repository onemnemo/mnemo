/** The lines of a table or list from top to bottom. */

import type { DatabaseRow } from "../api"
import type { DragItem } from "../table/row-drag"
import type { ViewGroupResult } from "../view/engine"

export type RowEntry =
  | { readonly kind: "group"; readonly key: string; readonly group: ViewGroupResult; readonly collapsed: boolean }
  | { readonly kind: "row"; readonly key: string; readonly row: DatabaseRow; readonly groupKey: string }
  | { readonly kind: "new"; readonly key: string; readonly groupKey: string }
  | { readonly kind: "footer"; readonly key: string; readonly groupKey: string; readonly values: Readonly<Record<string, number | null>> }

export function entriesOf(groups: readonly ViewGroupResult[], collapsed: ReadonlySet<string>, extras: { newLine: boolean; footer: boolean }): RowEntry[] {
  const entries: RowEntry[] = []
  for (const group of groups) {
    const grouped = group.key !== "all"
    const isCollapsed = grouped && collapsed.has(group.key)
    if (grouped) entries.push({ kind: "group", key: `g:${group.key}`, group, collapsed: isCollapsed })
    if (isCollapsed) continue
    for (const row of group.rows) entries.push({ kind: "row", key: `${group.key}:${row.noteId}`, row, groupKey: group.key })
    if (extras.newLine) entries.push({ kind: "new", key: `n:${group.key}`, groupKey: group.key })
    if (extras.footer) entries.push({ kind: "footer", key: `f:${group.key}`, groupKey: group.key, values: group.calcs })
  }
  return entries
}

export function dragItemsOf(entries: readonly RowEntry[]): DragItem[] {
  return entries.map((entry) => {
    if (entry.kind === "group") return { kind: "group", key: entry.group.key }
    return entry.kind === "row" ? { kind: "row", id: entry.row.noteId, groupKey: entry.groupKey } : { kind: "edge" }
  })
}
