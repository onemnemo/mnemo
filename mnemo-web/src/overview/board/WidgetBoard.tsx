import { useState, type CSSProperties, type KeyboardEvent } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { computePlacements, extentHeightForRows, placementsInOrder } from "../layout/compute"
import { freeCells } from "../layout/hints"
import { GAP, placementStyle, ROW_HEIGHT } from "../layout/metrics"
import { useBoardWidth } from "../layout/useBoardWidth"
import { useOverviewStore, type MoveDirection } from "../store"
import { findTileElement } from "../tile/find-tile"
import { sizeLabel } from "../tile/size-label"
import { WidgetTile } from "../tile/WidgetTile"
import { widgetNameOf } from "../widgets/registry"
import { AddHereSlot } from "./AddHereSlot"
import { DragSlot } from "./DragSlot"
import { useBoardDrag } from "./useBoardDrag"

interface WidgetBoardProps {
  widgets: readonly WidgetInstanceDto[]
  isEditMode: boolean
  onRemove: (instanceId: string) => void
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  onConfigure: (instanceId: string) => void
  onAdd: () => void
}

const ARROWS: Record<string, MoveDirection> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
}

// Tiles are absolutely positioned because a dense pack can override stored coordinates and a held tile sits outside any cell.
export function WidgetBoard({ widgets, isEditMode, onRemove, onResize, onConfigure, onAdd }: WidgetBoardProps) {
  const t = useT()
  const moveWidget = useOverviewStore((state) => state.moveWidget)
  const [said, setSaid] = useState("")
  // Cleared first so a repeat of the same sentence is read again.
  const say = (text: string) => {
    setSaid("")
    window.setTimeout(() => setSaid(text), 0)
  }
  const { ref, columnCount } = useBoardWidth<HTMLDivElement>()
  // Read here because the drag order is an input to the layout pass.
  const dragged = useOverviewStore((state) => state.dragged)
  const dragOrder = useOverviewStore((state) => state.dragOrder)
  const dragPosition = useOverviewStore((state) => state.dragPosition)

  const placements =
    dragged !== null && dragOrder !== null
      ? placementsInOrder(widgets, dragOrder, columnCount)
      : computePlacements(widgets, columnCount, -1)
  const usedRows = Math.max(0, ...placements.map((placement) => placement.row + placement.rowSpan))
  const contentHeight = extentHeightForRows(usedRows)

  const { onTilePointerDown } = useBoardDrag(ref, { columnCount })

  const nameOf = (instanceId: string) => {
    const widget = widgets.find((candidate) => candidate.instanceId === instanceId)
    return widget ? widgetNameOf(t, widget.widgetId) : ""
  }

  // A reorder re-parents the tile node and drops focus. Focus is restored on the next frame.
  const focusTile = (instanceId: string) =>
    requestAnimationFrame(() => findTileElement(instanceId)?.focus())

  const resized = (instanceId: string, size: WidgetSizeDto) => {
    onResize(instanceId, size)
    say(t("Overview", "WidgetResizedFormat", { 0: nameOf(instanceId), 1: sizeLabel(size) }))
  }

  const onTileKeyDown = (event: KeyboardEvent<HTMLElement>, instanceId: string) => {
    const direction = ARROWS[event.key]
    // Alt plus an arrow is browser history. The key is claimed anywhere in the tile.
    if (event.altKey && direction) event.preventDefault()
    // Other keys belong to buttons inside the tile when they have focus.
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

  const firstFree = isEditMode && dragged === null ? freeCells(placements, columnCount)[0] : undefined
  const draggedIndex = dragged === null ? -1 : widgets.findIndex((widget) => widget.instanceId === dragged)
  const draggedPlacement = draggedIndex < 0 ? undefined : placements[draggedIndex]

  const renderColumnsFor = (widget: WidgetInstanceDto) =>
    columnCount === 1 ? Math.max(2, widget.size.columns) : widget.size.columns

  const cell: CSSProperties = {
    "--overview-cell": `calc((100% - ${(columnCount - 1) * GAP}px) / ${columnCount})`,
    // Edit mode reserves a row below the content. A free cell is always available to drop onto.
    height: isEditMode ? contentHeight + (contentHeight > 0 ? GAP : 0) + ROW_HEIGHT : contentHeight,
  } as CSSProperties

  return (
    <>
      <div ref={ref} data-board="" role={isEditMode ? "list" : undefined} className="relative w-full" style={cell}>
        {draggedPlacement && <DragSlot placement={draggedPlacement} />}

        {widgets.map((widget, index) => {
          const placement = placements[index]
          const isDragging = widget.instanceId === dragged
          const floating = isDragging && dragPosition !== null

          return (
            <div
              key={widget.instanceId}
              className={cn(
                "absolute",
                isDragging ? "z-30" : "z-[1] has-[[data-resizing]]:z-30",
                "transition-[left,top,transform] duration-[var(--duration-normal)] ease-[cubic-bezier(0.215,0.61,0.355,1)]",
                isDragging && "transition-[transform] duration-[var(--duration-fast)]",
              )}
              style={{
                ...placementStyle(placement),
                ...(floating ? { left: dragPosition.x, top: dragPosition.y, transform: "scale(1.025)" } : null),
              }}
            >
              <WidgetTile
                instance={widget}
                isEditMode={isEditMode}
                isDragging={isDragging}
                columnCount={columnCount}
                renderColumns={renderColumnsFor(widget)}
                onRemove={onRemove}
                onResize={resized}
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
