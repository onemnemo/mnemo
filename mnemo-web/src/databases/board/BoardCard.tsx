/** One card of a board: the title, then the shown properties that have a value, side by side while they fit. */

import { memo, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { ItemMenuItems } from "../layout/ItemMenu"
import { hasValue, isPlainValue } from "../layout/item-values"
import { ItemTitleEditor } from "../layout/ItemTitleEditor"
import { PropertyValue } from "../layout/PropertyValue"
import type { Property } from "../model/schema"
import type { RowOps } from "../table/row-menu"

export interface BoardCardProps {
  row: DatabaseRow
  domId: string
  columnKey: string
  /** The properties the card shows under its title, in view order. */
  properties: readonly Property[]
  locale: string
  showIcon: boolean
  active: boolean
  peeked?: boolean
  selected: boolean
  dragging: boolean
  renaming: boolean
  /** The row verbs, or null in a read-only view. */
  ops: RowOps | null
  /** The properties Edit property lists. */
  editProperties: readonly Property[]
  onEditProperty: (rowId: string, propertyId: string) => void
  menuOpen: boolean
  onMenuOpenChange: (rowId: string, open: boolean) => void
  onMenuClosed?: (event: Event) => void
  onPress: (rowId: string, event: React.MouseEvent) => void
  onRename: (rowId: string) => void
  onRenamed: (title: string, refocus: boolean) => void
  onDragStart?: (rowId: string, columnKey: string, event: React.PointerEvent) => void
  /** The copy that follows the pointer in a drag: no ids, no handlers, an accent border. */
  ghost?: boolean
}

function BoardCardImpl({
  row,
  domId,
  columnKey,
  properties,
  locale,
  showIcon,
  active,
  peeked = false,
  selected,
  dragging,
  renaming,
  ops,
  editProperties,
  onEditProperty,
  menuOpen,
  onMenuOpenChange,
  onMenuClosed,
  onPress,
  onRename,
  onRenamed,
  onDragStart,
  ghost = false,
}: BoardCardProps) {
  const t = useT()
  const shown = properties.filter((property) => hasValue(row, property))
  const menuOf = (variant: "menu" | "context"): ReactNode =>
    ops ? <ItemMenuItems rowId={row.noteId} ops={ops} properties={editProperties} onRename={onRename} onEditProperty={onEditProperty} variant={variant} /> : null
  const more = <IconButton icon="ellipsis" iconSize={13} label={t("NotesEditor", "DatabaseRowMenu")} tabIndex={-1} className="p-1" onClick={() => onMenuOpenChange(row.noteId, true)} />
  const card = (
    <div
      id={ghost ? undefined : domId}
      role={ghost ? undefined : "gridcell"}
      aria-hidden={ghost || undefined}
      data-row-id={ghost ? undefined : row.noteId}
      data-card-column={ghost ? undefined : columnKey}
      aria-selected={selected || undefined}
      data-active={active ? "" : undefined}
      data-peeked={peeked ? "" : undefined}
      onPointerDown={(event) => {
        if (renaming || event.button !== 0 || !pressOnCard(event, "button, input")) return
        onDragStart?.(row.noteId, columnKey, event)
      }}
      onClick={(event) => {
        if (event.button !== 0 || !pressOnCard(event, "button")) return
        onPress(row.noteId, event)
      }}
      className={cn(
        "group/card relative flex cursor-pointer flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-[14px] select-none",
        ghost ? "border-accent bg-surface-float" : selected ? "border-accent bg-accent-wash" : peeked ? "border-line bg-frame-active" : "border-line-soft bg-surface-float hover:border-line",
        active && "outline-2 -outline-offset-1 outline-accent",
        dragging && "opacity-50",
      )}
    >
      {renaming ? (
        <div className="flex min-w-0 font-medium">
          <ItemTitleEditor initial={row.title} onFinish={onRenamed} />
        </div>
      ) : (
        <div className="flex min-w-0 items-start gap-1.5 leading-[20px] font-medium">
          {showIcon ? (
            row.emoji ? (
              <span className="flex h-5 w-[19px] shrink-0 items-center justify-center text-[15px] leading-none">{row.emoji}</span>
            ) : (
              <span className="flex h-5 w-[19px] shrink-0 items-center justify-center">
                <AppIcon name="file-text" size={15} className="text-ink-3" />
              </span>
            )
          ) : null}
          <span data-title-text className={cn("min-w-0 break-words", row.title.trim() === "" ? "text-ink-3" : "text-ink")}>
            {row.title.trim() === "" ? t("NotesEditor", "DatabaseRowUntitled") : row.title}
          </span>
        </div>
      )}
      {shown.length > 0 ? (
        // Starts under the title, past the icon.
        <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px]", showIcon && "pl-[25px]")}>
          {shown.map((property) => (
            <div key={property.id} data-property-id={property.id} className={cn("flex max-w-full min-w-0", property.type === "check" && "basis-full")}>
              <PropertyValue row={row} property={property} locale={locale} wrap muted={isPlainValue(property)} />
            </div>
          ))}
        </div>
      ) : null}
      {ops !== null && !renaming && !ghost ? (
        <span
          // The menu is a portal, and a context menu asked for inside it must not open the card's as well.
          onContextMenu={(event) => {
            if (event.target instanceof Node && !event.currentTarget.contains(event.target)) event.stopPropagation()
          }}
          className={cn(
            "absolute top-1.5 right-1.5 flex items-center rounded-md border border-line bg-canvas opacity-0 group-hover/card:opacity-100 focus-within:opacity-100",
            menuOpen && "opacity-100",
          )}
        >
          <IconButton icon="pencil" iconSize={13} label={t("NotesEditor", "DatabaseRowRename")} tabIndex={-1} className="p-1" onClick={() => onRename(row.noteId)} />
          {/* The menu is made only while it is open, since a board shows hundreds of cards. */}
          {menuOpen ? (
            <Menu open onOpenChange={(open) => onMenuOpenChange(row.noteId, open)}>
              <MenuTrigger asChild>{more}</MenuTrigger>
              <MenuContent align="start" onCloseAutoFocus={onMenuClosed}>{menuOf("menu")}</MenuContent>
            </Menu>
          ) : (
            more
          )}
        </span>
      ) : null}
    </div>
  )
  if (ops === null || ghost) return card
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{card}</ContextMenuTrigger>
      <ContextMenuContent>{menuOf("context")}</ContextMenuContent>
    </ContextMenu>
  )
}

// The card's menu is a portal, so its clicks reach the card through React though they are not inside it.
function pressOnCard(event: { target: EventTarget; currentTarget: Element }, skip: string): boolean {
  return event.target instanceof Element && event.currentTarget.contains(event.target) && event.target.closest(skip) === null
}

export const BoardCard = memo(BoardCardImpl)
