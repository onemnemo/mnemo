/** Row dragging with pointer events. The list is read from a ref so a drag goes on while the rows change. */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import { holdTouchScroll, TOUCH_HOLD_MS } from "../layout/touch-hold"
import { DRAG_THRESHOLD } from "./escape-watch"
import { autoScrollDelta, dropPlace, overDropArea, slotAt, type DragItem, type DropOptions, type DropPlace, type RowMove } from "./row-drag"
import { GUTTER_WIDTH } from "./RowGutter"
import { ROW_HEIGHT } from "./use-window"

export interface RowDrag {
  readonly id: string
  readonly place: DropPlace | null
}

interface Session {
  readonly id: string
  readonly startX: number
  readonly startY: number
  x: number
  y: number
  started: boolean
  /** A mouse press may drag at once; a touch press once it has held still. */
  armed: boolean
  place: DropPlace | null
  frame: number
}

export function useRowDrag({
  bodyRef,
  items,
  options,
  scroller,
  onDrop,
  onClick,
}: {
  bodyRef: RefObject<HTMLElement | null>
  items: readonly DragItem[]
  options: DropOptions
  /** The element that scrolls the note. */
  scroller: () => HTMLElement | null
  onDrop: (move: RowMove) => void
  /** Called for a press without a drag. */
  onClick: (rowId: string) => void
}): { drag: RowDrag | null; begin: (rowId: string, groupKey: string, event: ReactPointerEvent) => void } {
  const [drag, setDrag] = useState<RowDrag | null>(null)
  const live = useRef({ items, options, scroller, onDrop, onClick })
  live.current = { items, options, scroller, onDrop, onClick }
  const stop = useRef<(() => void) | null>(null)

  useEffect(() => () => stop.current?.(), [])

  const begin = useCallback(
    (rowId: string, groupKey: string, event: ReactPointerEvent) => {
      if (event.button !== 0) return
      // Stops the press from selecting text in the note.
      event.preventDefault()
      stop.current?.()
      const touch = event.pointerType === "touch"
      const session: Session = { id: rowId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, started: false, armed: !touch, place: null, frame: 0 }
      let release: (() => void) | null = null
      const hold = touch
        ? window.setTimeout(() => {
            session.armed = true
            release = holdTouchScroll()
          }, TOUCH_HOLD_MS)
        : undefined

      const update = () => {
        const body = bodyRef.current
        if (!body) return
        const { items: list, options: drop } = live.current
        const box = body.getBoundingClientRect()
        const shown = body.parentElement?.getBoundingClientRect() ?? box
        // The drag handles are in the left margin. Include it in the drop area.
        const area = { left: Math.max(box.left, shown.left) - GUTTER_WIDTH, right: Math.min(box.right, shown.right), top: box.top, bottom: box.bottom }
        const over = overDropArea(session.x, session.y, area, [live.current.scroller()?.getBoundingClientRect()])
        const place = over ? dropPlace(list, slotAt(session.y - box.top, list.length, ROW_HEIGHT), rowId, drop, groupKey) : null
        session.place = place
        setDrag((current) =>
          current && current.place?.slot === place?.slot && current.place?.groupKey === place?.groupKey && current.place?.afterRowId === place?.afterRowId
            ? current
            : { id: rowId, place },
        )
      }

      const tick = () => {
        const element = live.current.scroller()
        if (element) {
          const rect = element.getBoundingClientRect()
          const delta = autoScrollDelta(session.y, rect.top, rect.bottom)
          if (delta !== 0) {
            element.scrollTop += delta
            update()
          }
        }
        session.frame = requestAnimationFrame(tick)
      }

      const onMove = (move: PointerEvent) => {
        // The release happened where nothing heard it, outside the window say.
        if (session.started && (move.buttons & 1) === 0) {
          finish()
          return
        }
        session.x = move.clientX
        session.y = move.clientY
        if (!session.started) {
          if (Math.hypot(session.x - session.startX, session.y - session.startY) < DRAG_THRESHOLD) return
          if (!session.armed) {
            finish()
            return
          }
          session.started = true
          document.body.style.userSelect = "none"
          session.frame = requestAnimationFrame(tick)
        }
        update()
      }

      const finish = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onCancel)
        window.removeEventListener("keydown", onKey, true)
        window.removeEventListener("blur", onCancel)
        cancelAnimationFrame(session.frame)
        window.clearTimeout(hold)
        release?.()
        document.body.style.userSelect = ""
        stop.current = null
        setDrag(null)
      }
      const onUp = () => {
        const { started, place } = session
        finish()
        if (!started) live.current.onClick(rowId)
        else if (place) live.current.onDrop({ rowId, sourceGroupKey: groupKey, place })
      }
      const onCancel = () => finish()
      // In the capture phase and stopped, so the side peek behind the table does not take the Escape.
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== "Escape" || !session.started) return
        key.preventDefault()
        key.stopPropagation()
        finish()
      }

      window.addEventListener("pointermove", onMove)
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onCancel)
      window.addEventListener("keydown", onKey, true)
      window.addEventListener("blur", onCancel)
      stop.current = finish
    },
    [bodyRef],
  )

  return { drag, begin }
}
