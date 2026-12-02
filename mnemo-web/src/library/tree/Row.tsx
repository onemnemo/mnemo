import type { KeyboardEvent, MouseEvent, ReactNode } from "react"

import { tabs } from "@/app/tabs/store"
import { useWarmOnHover } from "@/app/useWarmOnHover"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"
import { routeOfItem } from "@/library/selection"
import type { LibraryKind } from "@/library/types"
import type { TreeDrag } from "@/library/useLibraryDrag"

import type { TreeDragHandle } from "./geometry"
import type { RowPosition } from "./row-model"
import { useTabStop } from "./useTabStop"

const INDENT = 14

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
  const route = rowKind !== "folder" && itemKind ? routeOfItem(itemKind, id).join("/") : null
  const warm = useWarmOnHover(editing ? null : route)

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
          onPointerEnter={warm.onPointerEnter}
          onPointerLeave={warm.onPointerLeave}
          onPointerDown={(event) => {
            warm.onPointerDown(event)
            if (handle && !editing) drag.press(event, handle)
          }}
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
            "group relative flex h-[30px] w-full cursor-pointer items-center gap-[9px] rounded-md pr-1.5 text-[14px] font-medium transition-colors",
            FOCUS_INSET,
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
