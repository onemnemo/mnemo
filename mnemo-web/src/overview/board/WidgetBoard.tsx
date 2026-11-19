import { useState, type CSSProperties, type KeyboardEvent } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { computePlacements, extentHeightForRows } from "../layout/compute"
import { freeCells } from "../layout/hints"
import { GAP, ROW_HEIGHT } from "../layout/metrics"
import { useBoardWidth } from "../layout/useBoardWidth"
import { useOverviewStore, type MoveDirection } from "../store"
import { sizeLabel } from "../tile/size-label"
import { WidgetTile } from "../tile/WidgetTile"
import { findWidget } from "../widgets/registry"
import { AddHereSlot } from "./AddHereSlot"
import { DragGhost } from "./DragGhost"
import { useBoardDrag } from "./useBoardDrag"

interface WidgetBoardProps {
  widgets: readonly WidgetInstanceDto[]
  isEditMode: boolean
  onRemove: (instanceId: string) => void
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  onConfigure: (instanceId: string) => void
  onAdd: () => void
}

/**
 * The tile grid: runs the layout engine, then positions every tile absolutely.
 *
 * Absolute rather than CSS Grid because the engine is not expressing a grid. Tiles carry stored
 * coordinates that a dense pack may override, an in-flight drag pins one tile and reflows the rest
 * around it, and the dragged tile is not in a cell at all while the pointer holds it. Grid
 * auto-placement decides all of that itself and cannot be told the answer.
 *
 * Column widths stay in CSS. The engine needs the column *count*, and only the count changes which
 * cell a tile lands in, so a width that moves inside its bucket repaints without re-running
 * placement or re-rendering a single tile.
 */
const ARROWS: Record<string, MoveDirection> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

export function WidgetBoard({ widgets, isEditMode, onRemove, onResize, onConfigure, onAdd }: WidgetBoardProps) {
  const t = useT()
  const moveWidget = useOverviewStore((state) => state.moveWidget)
  // The one polite live region: every move, resize and removal on the board is said here.
  const [said, setSaid] = useState("")
  // Cleared first so a repeat of the same sentence is read again.
  const say = (text: string) => {
    setSaid("")
    window.setTimeout(() => setSaid(text), 0)
  }
  const { ref, columnCount } = useBoardWidth<HTMLDivElement>()
  // Drag substate is read here rather than threaded down from the route: the anchor is an input to
  // the layout pass, and the layout pass is this component.
  const dragged = useOverviewStore((state) => state.dragged)
  const anchorIndex = useOverviewStore((state) => state.anchorIndex)
  const dragPosition = useOverviewStore((state) => state.dragPosition)

  // The dragged tile is placed first so it keeps the cell the pointer chose and everything else
  // resolves around it. -1 outside a drag, where placement runs in plain list order.
  const placements = computePlacements(widgets, columnCount, anchorIndex)
  const usedRows = Math.max(0, ...placements.map((placement) => placement.row + placement.rowSpan))
  const contentHeight = extentHeightForRows(usedRows)

  const { onTilePointerDown } = useBoardDrag(ref, { columnCount, usedRows, placements })

  const nameOf = (instanceId: string) => {
    const widget = widgets.find((candidate) => candidate.instanceId === instanceId)
    const registration = widget && findWidget(widget.widgetId)
    return registration ? t(registration.manifest.ns, registration.manifest.displayNameKey ?? "Title") : (widget?.widgetId ?? "")
  }

  // The tile node can be re-parented by a reorder, which drops focus, so it is put back next frame.
  const focusTile = (instanceId: string) =>
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-instance-id="${instanceId}"]`)?.focus())

  const resized = (instanceId: string, size: WidgetSizeDto) =>
    say(t("Overview", "WidgetResizedFormat", { 0: nameOf(instanceId), 1: sizeLabel(size) }))

  const onTileKeyDown = (event: KeyboardEvent<HTMLElement>, instanceId: string) => {
    const direction = ARROWS[event.key]
    // Alt and an arrow is the browser's history shortcut, which would leave Home and drop the draft,
    // so it is claimed wherever in the tile it is pressed. Only the tile itself moves.
    if (event.altKey && direction) event.preventDefault()
    // The other keys belong to the buttons inside the tile when they have focus.
    if (event.target !== event.currentTarget) return

    if (event.altKey && direction) {
      const position = moveWidget(instanceId, direction, columnCount)
      if (position === null) return
      if (position === "blocked") {
        say(t("Overview", "WidgetCannotMoveFormat", { 0: nameOf(instanceId) }))
        return
      }
      say(t("Overview", "WidgetMovedFormat", { 0: nameOf(instanceId), 1: position, 2: widgets.length }))
      focusTile(instanceId)
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      onConfigure(instanceId)
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      onRemove(instanceId)
    }
  }

  // The offer to add a tile goes in the first free cell, including the growth row, and only when
  // nothing is in the air: a dashed square under a moving tile is two answers to the same question.
  const firstFree = isEditMode && dragged === null ? freeCells(placements, columnCount)[0] : undefined
  const draggedPlacement = dragged === null ? undefined : placements[anchorIndex]

  // Below two columns every tile spans the board, so nothing should draw its narrow composition
  // however few cells it nominally owns.
  const renderColumnsFor = (widget: WidgetInstanceDto) =>
    columnCount === 1 ? Math.max(2, widget.size.columns) : widget.size.columns

  const cell: CSSProperties = {
    // One column's width, gaps already taken out. Declared once so every tile's left and width
    // derive from the same expression instead of each repeating the subtraction.
    "--overview-cell": `calc((100% - ${(columnCount - 1) * GAP}px) / ${columnCount})`,
    // Edit mode reserves a row below the content, so there is always a free cell to drop onto and
    // the board can grow downwards without the user having to make room first.
    height: isEditMode ? contentHeight + (contentHeight > 0 ? GAP : 0) + ROW_HEIGHT : contentHeight,
  } as CSSProperties

  return (
    <>
      <div ref={ref} data-board="" role={isEditMode ? "list" : undefined} className="relative w-full" style={cell}>
        {draggedPlacement && (
          <DragGhost
            placement={draggedPlacement}
            instance={widgets[anchorIndex]}
            renderColumns={renderColumnsFor(widgets[anchorIndex])}
          />
        )}

        {widgets.map((widget, index) => {
          const placement = placements[index]
          const isDragging = widget.instanceId === dragged
          // Free of the grid while the pointer holds it, and only once the gesture has reported a
          // position; before that it stays in its placed cell rather than jumping to a corner.
          const floating = isDragging && dragPosition !== null

          return (
            <div
              key={widget.instanceId}
              className={cn(
                "absolute",
                // The tile whose corner is held is raised too, so its outlines cover the neighbours.
                isDragging ? "z-30" : "z-[1] has-[[data-resizing]]:z-30",
                // Tiles slide to the position the engine gave them, which is how a reflow reads as
                // the board making room rather than as everything teleporting. The dragged tile is
                // excluded: it has to be where the pointer is this frame, not on its way there.
                // Only the coordinates animate here; the tile inside eases a span change itself.
                // The duration is the app's own 200ms rather than a literal, so that
                // reducing motion reaches the one animation on this board that would
                // otherwise keep sliding tiles around for someone who asked it not to.
                !isDragging &&
                  "transition-[left,top] duration-[var(--duration-slow)] ease-[cubic-bezier(0.215,0.61,0.355,1)]",
              )}
              style={{
                left: floating
                  ? dragPosition.x
                  : `calc(var(--overview-cell) * ${placement.column} + ${placement.column * GAP}px)`,
                top: floating ? dragPosition.y : placement.row * (ROW_HEIGHT + GAP),
                width: `calc(var(--overview-cell) * ${placement.columnSpan} + ${(placement.columnSpan - 1) * GAP}px)`,
                height: placement.rowSpan * ROW_HEIGHT + (placement.rowSpan - 1) * GAP,
              }}
            >
              <WidgetTile
                instance={widget}
                isEditMode={isEditMode}
                isDragging={isDragging}
                columnCount={columnCount}
                renderColumns={renderColumnsFor(widget)}
                onRemove={onRemove}
                onResize={onResize}
                onResizeCommit={resized}
                onConfigure={onConfigure}
                onTilePointerDown={onTilePointerDown}
                onTileKeyDown={onTileKeyDown}
              />
            </div>
          )
        })}

        {firstFree && <AddHereSlot cell={firstFree} onAdd={onAdd} />}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {said}
      </p>
    </>
  )
}
