import { useCallback, useEffect, useRef } from "react"
import type { PointerEvent as ReactPointerEvent, RefObject } from "react"

import { restoreTextSelection, suppressTextSelection } from "@/lib/dnd/drag-select"
import { placementsInOrder, readingOrder, computePlacements } from "../layout/compute"
import { cellWidthFor, GAP, ROW_HEIGHT, spanHeight, spanWidth } from "../layout/metrics"
import { useOverviewStore } from "../store"
import { insertionIndexAt, resolveCellWidth } from "./targeting"

// Compared per axis.
export const DRAG_START_THRESHOLD = 4

export interface BoardDragMetrics {
  columnCount: number
}

export interface BoardDrag {
  onTilePointerDown: (event: ReactPointerEvent, instanceId: string) => void
}

interface Press {
  pointerId: number
  instanceId: string
  columnSpan: number
  grabX: number
  grabY: number
  x: number
  y: number
}

export function useBoardDrag(boardRef: RefObject<HTMLElement | null>, metrics: BoardDragMetrics): BoardDrag {
  const pressed = useRef<Press | null>(null)
  const dragging = useRef(false)
  const pointer = useRef({ x: 0, y: 0 })
  const teardown = useRef<(() => void) | null>(null)

  // Read on each move so a reflow mid-drag aims at the grid on screen.
  const latest = useRef(metrics)
  useEffect(() => {
    latest.current = metrics
  })

  const finish = useCallback(() => {
    teardown.current?.()
    teardown.current = null
    pressed.current = null
    dragging.current = false
    restoreTextSelection()
    document.body.style.cursor = ""
  }, [])

  useEffect(() => finish, [finish])

  const syncToPointer = useCallback(() => {
    const board = boardRef.current
    const press = pressed.current
    if (board === null || press === null) return

    const rect = board.getBoundingClientRect()
    const { columnCount } = latest.current
    const cellWidth = resolveCellWidth(cellWidthFor(rect.width, columnCount), columnCount)

    const span = Math.min(press.columnSpan, columnCount)
    const maxX = Math.max(0, rect.width - spanWidth(span, cellWidth))
    const x = Math.min(maxX, Math.max(0, pointer.current.x - rect.left - press.grabX))
    const y = Math.max(0, pointer.current.y - rect.top - press.grabY)

    const store = useOverviewStore.getState()
    store.updateDragPosition(x, y)

    const { draft, dragOrder } = store
    if (dragOrder === null) return
    const placements = placementsInOrder(draft, dragOrder, columnCount)
    const shown = readingOrder(draft, placements)
    const rects = shown.map((id) => {
      const p = placements[draft.findIndex((widget) => widget.instanceId === id)]
      return {
        x: p.column * (cellWidth + GAP),
        y: p.row * (ROW_HEIGHT + GAP),
        width: spanWidth(p.columnSpan, cellWidth),
        height: spanHeight(p.rowSpan),
      }
    })
    const current = shown.indexOf(press.instanceId)
    const pointerInBoard = { x: pointer.current.x - rect.left, y: pointer.current.y - rect.top }
    const next = insertionIndexAt(pointerInBoard, rects, current)
    if (next === current) return

    const others = shown.filter((id) => id !== press.instanceId)
    others.splice(next, 0, press.instanceId)
    store.setDragOrder(others)
  }, [boardRef])

  const onTilePointerDown = useCallback(
    (event: ReactPointerEvent, instanceId: string) => {
      if (event.button !== 0 || teardown.current !== null) return
      // Touch is left to the browser because a finger crosses the threshold inside scroll slop.
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return

      const board = boardRef.current
      if (board === null) return

      const store = useOverviewStore.getState()
      const index = store.draft.findIndex((widget) => widget.instanceId === instanceId)
      if (index < 0) return

      const tile = (event.currentTarget as HTMLElement).getBoundingClientRect()
      pressed.current = {
        pointerId: event.pointerId,
        instanceId,
        columnSpan: store.draft[index].size.columns,
        grabX: event.clientX - tile.left,
        grabY: event.clientY - tile.top,
        x: event.clientX,
        y: event.clientY,
      }
      pointer.current = { x: event.clientX, y: event.clientY }

      const onMove = (moveEvent: PointerEvent) => {
        const from = pressed.current
        if (from === null || moveEvent.pointerId !== from.pointerId) return
        pointer.current = { x: moveEvent.clientX, y: moveEvent.clientY }

        if (!dragging.current) {
          const movedX = Math.abs(moveEvent.clientX - from.x)
          const movedY = Math.abs(moveEvent.clientY - from.y)
          if (movedX <= DRAG_START_THRESHOLD && movedY <= DRAG_START_THRESHOLD) return

          dragging.current = true
          suppressTextSelection()
          document.body.style.cursor = "grabbing"
          const begun = useOverviewStore.getState()
          const placements = computePlacements(begun.draft, latest.current.columnCount, -1)
          begun.beginDrag(from.instanceId, readingOrder(begun.draft, placements))
        }

        syncToPointer()
      }

      // Scrolling moves the board under a still pointer.
      const onScroll = () => {
        if (dragging.current) syncToPointer()
      }

      const onUp = (upEvent: PointerEvent) => {
        const from = pressed.current
        if (from === null || upEvent.pointerId !== from.pointerId) return

        const wasDragging = dragging.current
        finish()

        if (wasDragging) useOverviewStore.getState().completeDrag()
      }

      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pressed.current?.pointerId) return
        const wasDragging = dragging.current
        finish()
        if (wasDragging) useOverviewStore.getState().cancelDrag()
      }

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (!dragging.current) return
        // Capture phase so this runs before the page Escape handling.
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        if (keyEvent.key !== "Escape") return

        useOverviewStore.getState().cancelDrag()
        finish()
      }

      const onContextMenu = (menuEvent: Event) => {
        if (dragging.current) menuEvent.preventDefault()
      }

      window.addEventListener("pointermove", onMove)
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onCancel)
      window.addEventListener("keydown", onKeyDown, true)
      window.addEventListener("contextmenu", onContextMenu, true)
      window.addEventListener("scroll", onScroll, true)

      teardown.current = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onCancel)
        window.removeEventListener("keydown", onKeyDown, true)
        window.removeEventListener("contextmenu", onContextMenu, true)
        window.removeEventListener("scroll", onScroll, true)
      }
    },
    [boardRef, finish, syncToPointer],
  )

  return { onTilePointerDown }
}
