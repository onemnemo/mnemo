import type { ReactNode } from "react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"

import type { TabMenuEntry } from "./tab-menu-items"

// Radix must render no element of its own since that would break the tablist.
export function TabContextMenu({
  entries,
  children,
}: {
  entries: readonly TabMenuEntry[]
  children: ReactNode
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry) =>
          entry.kind === "separator" ? (
            <ContextMenuSeparator key={entry.id} />
          ) : (
            <ContextMenuItem key={entry.id} icon={entry.icon} disabled={entry.disabled} onSelect={entry.run}>
              {entry.label}
            </ContextMenuItem>
          ),
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
