/** Selects a range of cells by dragging. The table scrolls while the pointer is near an edge. */

import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from "react"

import { rangeBetween, sameCell, type GridPosition, type GridState } from "./grid-keys"
import type { LiveGrid } from "./live-grid"
import { columnAtOffset } from "./range-geometry"
import { ROW_HEIGHT } from "./use-window"

/** Drag auto scroll. Edge zone in px, max step in px and interval in ms. */
const SCROLL_EDGE = 36
const SCROLL_STEP = 24
const AUTO_SCROLL_MS = 30

/** Scroll step for a pointer at `at`. 0 away from the edges and faster closer to or past them. */
function edgeStep(at: number, from: number, to: number): number {
  const into = at < from + SCROLL_EDGE ? at - (from + SCROLL_EDGE) : at > to - SCROLL_EDGE ? at - (to - SCROLL_EDGE) : 0
  return Math.sign(into) * Math.ceil((Math.min(Math.abs(into), SCROLL_EDGE) / SCROLL_EDGE) * SCROLL_STEP)
}

export function useCellDrag({
  bodyRef,
  headRef,
  sidewaysRef,
  live,
  stateRef,
  quiet,
  finishEdit,
  setRange,
  scrollerOf,
  followBody,
}: {
  bodyRef: RefObject<HTMLElement | null>
  headRef: RefObject<HTMLElement | null>
  sidewaysRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  quiet: RefObject<GridPosition | null>
  finishEdit: (next: GridState) => void
  setRange: (next: GridState) => void
  scrollerOf: () => HTMLElement | null
  /** Scrolls the header to the body's position. */
  followBody: (left: number) => void
}) {
  // A drag or Shift+click still fires a click afterwards. Ignore that click.
  const swallowClick = useRef(false)
  const endDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => endDrag.current?.(), [])

  /** Computed from the position instead of the DOM. This also works for rows that are not rendered. */
  const cellAt = useCallback(
    (clientX: number, clientY: number): GridPosition | null => {
      const body = bodyRef.current
      if (!body) return null
      const box = body.getBoundingClientRect()
      const entry = Math.min(Math.max(Math.floor((clientY - box.top) / ROW_HEIGHT), 0), live.current.entries.length - 1)
      // A header or footer maps to the nearest row above it, else below.
      let at = entry
      while (at >= 0 && live.current.entries[at]?.kind !== "row") at--
      if (at < 0) {
        at = entry
        while (at < live.current.entries.length && live.current.entries[at]?.kind !== "row") at++
      }
      const found = live.current.entries[at]
      const column = columnAtOffset(live.current.offsets, clientX - box.left)
      if (found?.kind !== "row" || column < 0) return null
      return { rowId: found.row.noteId, groupKey: found.groupKey, columnId: live.current.layout.columnIds[column] }
    },
    [bodyRef, live],
  )

  /** The visible area for drag scrolling. Null where an element has no size. */
  const scrollEdges = useCallback(() => {
    const outer = scrollerOf()?.getBoundingClientRect()
    const header = headRef.current?.getBoundingClientRect()
    const inner = sidewaysRef.current?.getBoundingClientRect()
    return {
      view: outer && outer.height > 0 ? { top: Math.max(outer.top, header?.bottom ?? outer.top), bottom: outer.bottom } : null,
      sideways: inner && inner.width > 0 ? { left: inner.left, right: inner.right } : null,
    }
  }, [headRef, sidewaysRef, scrollerOf])

  /** For a pointer past an edge, pick the last visible cell. */
  const clampToView = useCallback(
    (x: number, y: number): [number, number] => {
      const { view: shown, sideways } = scrollEdges()
      return [
        sideways ? Math.min(Math.max(x, sideways.left + 1), sideways.right - 1) : x,
        shown ? Math.min(Math.max(y, shown.top + 1), shown.bottom - 1) : y,
      ]
    },
    [scrollEdges],
  )

  const onCellDown = useCallback(
    (pressed: GridPosition, event: MouseEvent<HTMLDivElement>) => {
      // Reset in case an earlier drag never got its click.
      swallowClick.current = false
      endDrag.current?.()
      const current = stateRef.current
      const moves = !sameCell(live.current.layout, current.active, pressed)
      // Scrolling the pressed cell into view would move it from under the pointer and lose the click.
      if (moves) quiet.current = pressed
      if (event.button !== 0 || current.editing) {
        if (moves) finishEdit({ active: pressed, editing: false })
        return
      }
      if (event.shiftKey && current.active) {
        const stretched = rangeBetween(current.anchor ?? current.active, pressed)
        if (moves) quiet.current = stretched.active
        setRange(stretched)
        swallowClick.current = true
        event.preventDefault()
        return
      }
      if (moves || current.anchor || current.all) finishEdit({ active: pressed, editing: false })
      let dragged = false
      let at = { x: event.clientX, y: event.clientY }
      let scrolling: number | undefined
      const follow = () => {
        const over = cellAt(...clampToView(at.x, at.y))
        if (!over) return
        if (!dragged && sameCell(live.current.layout, over, pressed)) return
        if (!dragged) scrolling = window.setInterval(autoScroll, AUTO_SCROLL_MS)
        dragged = true
        window.getSelection()?.removeAllRanges()
        const next = rangeBetween(pressed, over)
        const now = stateRef.current
        if (sameCell(live.current.layout, now.active, over)) return
        // The drag already scrolls at the edges. Revealing the cell would also move the table under the pointer.
        quiet.current = over
        setRange(next)
      }
      // A pointer held still at an edge fires no events. Scroll on a timer.
      const autoScroll = () => {
        const { view: shown, sideways } = scrollEdges()
        const down = shown ? edgeStep(at.y, shown.top, shown.bottom) : 0
        const right = sideways ? edgeStep(at.x, sideways.left, sideways.right) : 0
        if (down === 0 && right === 0) return
        const vertical = scrollerOf()
        if (vertical) vertical.scrollTop += down
        const wide = sidewaysRef.current
        if (wide) {
          wide.scrollLeft += right
          followBody(wide.scrollLeft)
        }
        follow()
      }
      const move = (pointer: PointerEvent) => {
        if ((pointer.buttons & 1) === 0) return up()
        at = { x: pointer.clientX, y: pointer.clientY }
        follow()
      }
      const up = () => {
        window.clearInterval(scrolling)
        endDrag.current = null
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", up)
        window.removeEventListener("pointercancel", up)
        if (dragged) swallowClick.current = true
      }
      endDrag.current = up
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", up)
      window.addEventListener("pointercancel", up)
    },
    [sidewaysRef, live, stateRef, quiet, finishEdit, setRange, cellAt, scrollEdges, clampToView, scrollerOf, followBody],
  )

  return { swallowClick, onCellDown }
}
