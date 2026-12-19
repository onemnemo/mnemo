import { useContext, useState } from "react"
import type { ComponentProps, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, SyntheticEvent } from "react"

import { tabs } from "@/app/tabs/store"
import { useWarmOnHover } from "@/app/useWarmOnHover"
import { AppIcon } from "@/components/icon/AppIcon"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Menu, MenuTrigger } from "@/components/ui/menu"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { togglesPick, TreePicksContext } from "@/library/picks"
import { PicksMenu } from "@/library/PicksMenu"
import { routeOfItem } from "@/library/selection"
import type { LibraryKind } from "@/library/types"
import type { TreeDrag } from "@/library/useLibraryDrag"

import { ROW_INDENT, ROW_INSET, type TreeDragHandle } from "./geometry"
import type { RowPosition } from "./row-model"
import { useTabStop } from "./useTabStop"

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
  add,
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
  add?: { label: string; run: () => void } | { label: string; menu: ReactNode }
  menu: ReactNode
  opensDialog?: () => boolean
}) {
  const t = useT()
  const tabIndex = useTabStop(treeKey)
  const route = rowKind !== "folder" && itemKind ? routeOfItem(itemKind, id).join("/") : null
  const picks = useContext(TreePicksContext)
  const picked = picks.covered.has(treeKey)
  // Held from the open so the menu does not change while it fades out.
  const [menuForPicks, setMenuForPicks] = useState(false)
  const dragged = handle !== null && (drag.sourceKey === treeKey || (drag.handle?.group !== undefined && picked))
  const warm = useWarmOnHover(editing ? null : route)

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          aria-selected={picks.count > 0 ? picked : selected}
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
            if (fromActions(event)) return
            warm.onPointerDown(event)
            if (handle && !editing) drag.press(event, handle)
          }}
          onClick={(event) => {
            if (editing || (handle && drag.suppressClick(treeKey))) return
            if (picks.click(event, treeKey)) return event.currentTarget.focus()
            onActivate(event)
          }}
          onMouseDown={(event) => {
            // Shift would otherwise select the text between the two clicks.
            if ((route && event.button === 1) || (event.shiftKey && !editing)) event.preventDefault()
          }}
          onContextMenu={() => {
            setMenuForPicks(picked && picks.count > 1)
            if (!picked) picks.clear()
          }}
          onAuxClick={(event) => {
            if (!route || event.button !== 1) return
            event.preventDefault()
            tabs.openInBackground(route)
          }}
          onDoubleClick={(event) => !event.shiftKey && !togglesPick(event) && onDoubleClick?.()}
          onKeyDown={(event) => {
            if (editing) return
            if (event.key === " " && event.ctrlKey) {
              event.preventDefault()
              picks.toggle(treeKey)
            } else if (event.key === "Delete" && picks.count > 0) {
              event.preventDefault()
              picks.remove()
            } else onKeyActivate(event)
          }}
          style={{
            paddingLeft: ROW_INSET + depth * ROW_INDENT,
            opacity: dragged ? 0.35 : undefined,
            transitionDuration: "var(--duration-instant)",
          }}
          className={cn(
            "group relative flex h-[30px] w-full cursor-pointer items-center gap-[9px] rounded-md pr-1 text-[14px] transition-colors",
            FOCUS_INSET,
            selected && "font-medium",
            picked
              ? "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-ink"
              : selected
                ? "bg-frame-active text-ink"
                : "text-ink-2 hover:bg-frame-hover",
          )}
        >
          {leading}
          {editing ?? (
            <span className="min-w-0 flex-1 truncate" title={title ?? label}>
              {label}
            </span>
          )}
          {editing ? null : (
            <span
              data-row-actions
              className="hidden shrink-0 gap-px group-focus-within:flex group-hover:flex group-data-[state=open]:flex has-data-[state=open]:flex"
            >
              <RowAction
                label={t("Library", "MoreActions")}
                run={(button) => openMenuAt(button)}
              >
                <AppIcon name="common/ellipsis" size={14} />
              </RowAction>
              {add && "menu" in add ? (
                // The menu is in a portal but its events still bubble through React to the row.
                <span
                  className="contents"
                  onClick={stop}
                  onDoubleClick={stop}
                  onMouseDown={stop}
                  onAuxClick={stop}
                  onContextMenu={stop}
                  onKeyDown={stop}
                >
                  <Menu>
                    <MenuTrigger asChild>
                      <RowAction label={add.label}>
                        <AppIcon name="plus" size={14} />
                      </RowAction>
                    </MenuTrigger>
                    {add.menu}
                  </Menu>
                </span>
              ) : add ? (
                <RowAction label={add.label} run={add.run}>
                  <AppIcon name="plus" size={14} />
                </RowAction>
              ) : null}
            </span>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent opensDialog={opensDialog}>{menuForPicks ? <PicksMenu /> : menu}</ContextMenuContent>
    </ContextMenu>
  )
}

// The row's own context menu opened under the button. Both show the same items.
function openMenuAt(button: HTMLElement) {
  const row = button.closest<HTMLElement>("[role='treeitem']")
  if (!row) return
  const box = button.getBoundingClientRect()
  row.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom + 4, button: 2 }),
  )
}

const stop = (event: SyntheticEvent) => event.stopPropagation()

// Pointerdown still bubbles from the row's buttons and its menu so an open menu elsewhere hears it and closes. The row skips it here instead.
function fromActions(event: PointerEvent<HTMLElement>): boolean {
  const target = event.target as Element
  return !event.currentTarget.contains(target) || target.closest("[data-row-actions]") !== null
}

// Props a menu trigger passes in are spread first so its handlers still run.
function RowAction({
  label,
  run,
  children,
  ...trigger
}: { label: string; run?: (button: HTMLElement) => void; children: ReactNode } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...trigger}
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(event) => {
        trigger.onClick?.(event)
        event.stopPropagation()
        run?.(event.currentTarget)
      }}
      onKeyDown={(event) => {
        trigger.onKeyDown?.(event)
        event.stopPropagation()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className="grid size-[22px] place-items-center rounded-md text-ink-3 hover:bg-frame-active hover:text-ink data-[state=open]:bg-frame-active data-[state=open]:text-ink"
    >
      {children}
    </button>
  )
}
