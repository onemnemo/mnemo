/** The row menu as a dropdown and as a context menu. */

import type { ReactNode } from "react"

import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { MenuItem, MenuSeparator } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { rowMenuEntries, type RowOps } from "./row-menu"

/** Entries are built when the menu opens. A large table does not build them for every row. */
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
