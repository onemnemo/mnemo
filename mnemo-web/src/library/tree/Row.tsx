import type { KeyboardEvent, MouseEvent, ReactNode } from "react"

import { tabs } from "@/app/tabs/store"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { cn } from "@/lib/utils"
import { routeOfItem } from "@/library/selection"
import type { LibraryKind } from "@/library/types"
import type { TreeDrag } from "@/library/useLibraryDrag"

import type { TreeDragHandle } from "./geometry"
import type { RowPosition } from "./row-model"
import { useTabStop } from "./useTabStop"

const INDENT = 14

/**
 * One 30px tree row: a leading mark, a label, and what trails it. States in order of precedence are
 * dragging (faded), current (active chip), hover (hover chip), rest.
 */
export function Row({
  treeKey,
  rowKind,
  id,
  depth,
  position,
  folderId,
  itemKind,
  selected,
  expanded,
  drag,
  handle,
  editing,
  onActivate,
  onKeyActivate,
  onDoubleClick,
  leading,
  label,
  title,
  trailing,
  menu,
  opensDialog,
}: {
  treeKey: string
  rowKind: "folder" | "note" | "child"
  id: string
  depth: number
  position?: RowPosition
  folderId: string | null
  itemKind?: LibraryKind
  selected?: boolean
  expanded?: boolean
  drag: TreeDrag
  handle: TreeDragHandle | null
  editing: ReactNode | null
  onActivate: (event: MouseEvent) => void
  onKeyActivate: (event: KeyboardEvent) => void
  onDoubleClick?: () => void
  leading: ReactNode
  label: string
  title?: string
  trailing?: ReactNode
  menu: ReactNode
  opensDialog?: () => boolean
}) {
  const tabIndex = useTabStop(treeKey)
  // The page a row opens, for the gestures that open it in a tab of its own.
  const route = rowKind !== "folder" && itemKind ? routeOfItem(itemKind, id).join("/") : null

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          aria-selected={selected}
          aria-level={depth + 1}
          aria-posinset={position?.pos}
          aria-setsize={position?.size}
          aria-expanded={expanded}
          tabIndex={tabIndex}
          data-tree-key={treeKey}
          data-row-item-kind={itemKind}
          data-row-kind={rowKind}
          data-row-id={id}
          data-row-depth={depth}
          data-row-folder={folderId ?? ""}
          onPointerDown={(event) => handle && !editing && drag.press(event, handle)}
          onClick={(event) => {
            if (editing || (handle && drag.suppressClick(treeKey))) return
            onActivate(event)
          }}
          onMouseDown={(event) => route && event.button === 1 && event.preventDefault()}
          onAuxClick={(event) => {
            if (!route || event.button !== 1) return
            event.preventDefault()
            tabs.openInBackground(route)
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={(event) => {
            if (editing) return
            onKeyActivate(event)
          }}
          style={{
            paddingLeft: 8 + depth * INDENT,
            opacity: handle && drag.sourceKey === treeKey ? 0.35 : undefined,
            transitionDuration: "var(--duration-instant)",
          }}
          className={cn(
            "group relative flex h-[30px] w-full cursor-pointer items-center gap-[9px] rounded-md pr-1.5 text-[14px] font-medium outline-none transition-colors",
            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            selected ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover",
          )}
        >
          {leading}
          {editing ?? (
            <span className="min-w-0 flex-1 truncate" title={title ?? label}>
              {label}
            </span>
          )}
          {trailing}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent opensDialog={opensDialog}>{menu}</ContextMenuContent>
    </ContextMenu>
  )
}
