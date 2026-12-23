/** The controls left of a row: add below, the drag handle with its menu, and the checkbox. */

import { memo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"

import { Checkbox } from "@/components/ui/checkbox"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { RowMenuItems } from "./RowMenu"
import type { RowOps } from "./row-menu"

/** Wide enough for the three controls; the grid places it just outside the table's left edge. */
export const GUTTER_WIDTH = 74

export interface RowGutterProps {
  rowId: string
  groupKey: string
  /** Where the row starts in the gutter, and how tall it is. */
  top: number
  height: number
  /** The pointer is on this row, or its menu is open, or it is being dragged. */
  active: boolean
  selected: boolean
  /** The row is part of a range of cells. */
  inRange?: boolean
  /** Some row is ticked, so every row shows its box. */
  anySelected: boolean
  /** The note leaves less room than the gutter needs, so the add button is left out. */
  narrow: boolean
  menuOpen: boolean
  ops: RowOps
  /** The handle's menu, when it is not the table's row menu. */
  menuItems?: ReactNode
  onHover: (rowId: string) => void
  onLeave: (rowId: string) => void
  onSelect: (rowId: string, shift: boolean) => void
  onMenu: (rowId: string | null, groupKey: string) => void
  onMenuClosed?: (event: Event) => void
  onDragStart: (rowId: string, groupKey: string, event: ReactPointerEvent) => void
}

export const RowGutter = memo(function RowGutter({
  rowId,
  groupKey,
  top,
  height,
  active,
  selected,
  inRange,
  anySelected,
  narrow,
  menuOpen,
  ops,
  menuItems,
  onHover,
  onLeave,
  onSelect,
  onMenu,
  onMenuClosed,
  onDragStart,
}: RowGutterProps) {
  const t = useT()
  const shift = useRef(false)
  const reveal = "transition-opacity duration-[var(--duration-fast)]"

  return (
    <div
      role="presentation"
      data-row-gutter={rowId}
      data-in-range={inRange ? "" : undefined}
      style={{ top, height }}
      onPointerEnter={() => onHover(rowId)}
      onPointerLeave={() => onLeave(rowId)}
      className={cn("absolute inset-x-0 flex items-center justify-end pr-1", inRange && "bg-accent/10")}
    >
      <span className={cn("flex shrink-0 items-center", reveal, active ? "opacity-100" : "opacity-0 focus-within:opacity-100")}>
        {narrow ? null : (
          <IconButton
            icon="plus"
            iconSize={15}
            label={t("NotesEditor", "DatabaseRowAddBelow")}
            className="p-1"
            tabIndex={-1}
            onClick={() => ops.insertBelow(rowId, groupKey)}
          />
        )}
        <span className="relative">
          {/* The anchor is inert, so the menu opens from a click that ends the press and not from its start, which belongs to the drag. */}
          {menuOpen ? (
            <Menu open onOpenChange={(open) => (open ? undefined : onMenu(null, groupKey))}>
              <MenuTrigger asChild>
                <span aria-hidden className="pointer-events-none absolute inset-0" />
              </MenuTrigger>
              <MenuContent
                onCloseAutoFocus={(event) => {
                  onMenuClosed?.(event)
                  event.preventDefault()
                }}
              >
                {menuItems ?? <RowMenuItems rowId={rowId} ops={ops} variant="menu" />}
              </MenuContent>
            </Menu>
          ) : null}
          <IconButton
            icon="grip-vertical"
            iconSize={15}
            label={t("NotesEditor", "DatabaseRowDrag")}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="cursor-grab touch-none p-1"
            tabIndex={-1}
            onPointerDown={(event) => onDragStart(rowId, groupKey, event)}
            // A keyboard press arrives as a click with no pointer; a pointer press is told apart by the drag.
            onClick={(event) => {
              if (event.detail === 0) onMenu(rowId, groupKey)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              onMenu(rowId, groupKey)
            }}
          />
        </span>
      </span>
      <span
        onClickCapture={(event) => {
          shift.current = event.shiftKey
        }}
        className={cn("grid size-6 shrink-0 place-items-center", reveal, active || selected || anySelected ? "opacity-100" : "opacity-0 focus-within:opacity-100")}
      >
        <Checkbox tabIndex={-1} checked={selected} label={t("NotesEditor", "DatabaseRowSelect")} onToggle={() => onSelect(rowId, shift.current)} />
      </span>
    </div>
  )
})
