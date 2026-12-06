/** The row menu drawn two ways, from one list of entries. */

import type { ReactNode } from "react"

import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { MenuItem, MenuSeparator } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { rowMenuEntries, type RowOps } from "./row-menu"

/** Built when the menu opens, so a table of many rows does not make the list for each one. */
export function RowMenuItems({ rowId, ops, variant }: { rowId: string; ops: RowOps; variant: "menu" | "context" }): ReactNode {
  const t = useT()
  return rowMenuEntries(t, rowId, ops).map((entry) => {
    if (entry.kind === "separator") return variant === "menu" ? <MenuSeparator key={entry.id} /> : <ContextMenuSeparator key={entry.id} />
    return variant === "menu" ? (
      <MenuItem key={entry.id} icon={entry.icon} danger={entry.danger} onSelect={entry.run}>
        {entry.label}
      </MenuItem>
    ) : (
      <ContextMenuItem key={entry.id} icon={entry.icon} danger={entry.danger} onSelect={entry.run}>
        {entry.label}
      </ContextMenuItem>
    )
  })
}
