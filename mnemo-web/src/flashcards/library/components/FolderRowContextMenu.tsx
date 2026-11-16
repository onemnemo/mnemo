import type { ReactNode } from "react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"

import type { FolderMenuEntry } from "./folder-row-menu-items"

/** Renders the folder's verb list with the right-click family. */
function renderFolderContextMenu(entries: readonly FolderMenuEntry[]) {
  return entries.map((entry) => {
    switch (entry.kind) {
      case "separator":
        return <ContextMenuSeparator key={entry.id} />
      case "item":
        return (
          <ContextMenuItem
            key={entry.id}
            icon={entry.icon}
            emphasis={entry.emphasis}
            danger={entry.danger}
            disabled={entry.disabled}
            onSelect={entry.run}
          >
            {entry.label}
          </ContextMenuItem>
        )
    }
  })
}

/** Right-click menu for a folder row. Disabled while the name is edited so the webview keeps its own menu. */
export function FolderRowContextMenu({
  entries,
  disabled,
  opensEditor,
  children,
}: {
  entries: readonly FolderMenuEntry[]
  disabled?: boolean
  opensEditor: () => boolean
  children: ReactNode
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent opensDialog={opensEditor}>{renderFolderContextMenu(entries)}</ContextMenuContent>
    </ContextMenu>
  )
}
