/** The controls left of a row: add below, the drag handle with its menu, and the checkbox. */

import { memo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"

import { Checkbox } from "@/components/ui/checkbox"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { RowMenuItems } from "./RowMenu"
import type { RowOps } from "./row-menu"

/** Fits the three controls. The grid places it just outside the table's left edge. */
export const GUTTER_WIDTH = 72

export interface RowGutterProps {
  rowId: string
  groupKey: string
  top: number
  height: number
  /** The row is hovered, has its menu open or is being dragged. */
  active: boolean
  selected: boolean
  inRange?: boolean
  /** Some row is selected. Every row then shows its checkbox. */
  anySelected: boolean
  /** The note is too narrow for the full gutter. The add button is hidden. */
  narrow: boolean
  menuOpen: boolean
  ops: RowOps
  /** Replaces the table's row menu on the handle. */
  menuItems?: ReactNode
  onHover: (rowId: string) => void
  onLeave: (rowId: string) => void
  onSelect: (rowId: string, shift: boolean) => void
  onMenu: (rowId: string | null) => void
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
      className={cn("absolute inset-x-0 flex items-center justify-end gap-0.5 pr-1.5", inRange && "bg-accent/10")}
    >
      <span className={cn("flex items-center", reveal, active ? "opacity-100" : "opacity-0 focus-within:opacity-100")}>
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
          {/* The anchor is inert. The menu opens on click after the pointer is released. Opening on pointer down would conflict with dragging. */}
          {menuOpen ? (
            <Menu open onOpenChange={(open) => (open ? undefined : onMenu(null))}>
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
            // A keyboard activation is a click with `detail` 0. The drag code handles pointer clicks.
            onClick={(event) => {
              if (event.detail === 0) onMenu(rowId)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              onMenu(rowId)
            }}
          />
        </span>
      </span>
      <span
        onClickCapture={(event) => {
          shift.current = event.shiftKey
        }}
        className={cn("grid size-6 place-items-center", reveal, active || selected || anySelected ? "opacity-100" : "opacity-0 focus-within:opacity-100")}
      >
        <Checkbox tabIndex={-1} checked={selected} label={t("NotesEditor", "DatabaseRowSelect")} onToggle={() => onSelect(rowId, shift.current)} />
      </span>
    </div>
  )
})
