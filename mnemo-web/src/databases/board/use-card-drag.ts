/**
 * Dragging a card with pointer events. A press that moves 4 px becomes a drag, and one that never moves
 * stays a click. A touch press has to hold still first; one that moves sooner is a scroll. The copy under
 * the pointer is moved through its style, so a move does not draw the board again.
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import { holdTouchScroll, TOUCH_HOLD_MS } from "../layout/touch-hold"
import { autoScrollDelta, overDropArea } from "../table/row-drag"
import { boardDropPlace, CARD_GAP, type BoardDropPlace, type ColumnBox } from "./board-drag"

const THRESHOLD = 4

export interface CardDrag {
  readonly id: string
  readonly columnKey: string
  readonly place: BoardDropPlace | null
  /** Where the copy starts, and the card's width. */
  readonly left: number
  readonly top: number
  readonly width: number
}

export interface CardDrop {
  readonly rowId: string
  readonly sourceColumnKey: string
  readonly place: BoardDropPlace
}

interface Session {
  readonly id: string
  readonly columnKey: string
  readonly startX: number
  readonly startY: number
  x: number
  y: number
  started: boolean
  armed: boolean
  place: BoardDropPlace | null
  /** The pointer moved since the drop place was last worked out. */
  stale: boolean
  frame: number
}

/** Reads the columns and the cards they show from the board's DOM. */
function measure(board: HTMLElement, takesCards: (key: string) => boolean): ColumnBox[] {
  return [...board.querySelectorAll<HTMLElement>("[data-column-key]")].map((column) => {
    const key = column.dataset.columnKey ?? ""
    const box = column.getBoundingClientRect()
    const header = column.querySelector<HTMLElement>("[data-column-header]")?.getBoundingClientRect()
    const cards = [...column.querySelectorAll<HTMLElement>("[data-row-id]")].map((card) => {
      const rect = card.getBoundingClientRect()
      return { id: card.dataset.rowId ?? "", top: rect.top, bottom: rect.bottom }
    })
    return { key, left: box.left, right: box.right, top: box.top, bodyTop: header ? header.bottom + CARD_GAP : box.top, takesCards: takesCards(key), cards }
  })
}

export function useCardDrag({
  boardRef,
  sideScrollerRef,
  ghostRef,
  scroller,
  takesCards,
  onDrop,
}: {
  boardRef: RefObject<HTMLElement | null>
  /** The board's own sideways scroller. */
  sideScrollerRef: RefObject<HTMLElement | null>
  /** The copy that follows the pointer, moved through its style. */
  ghostRef: RefObject<HTMLElement | null>
  /** The element that scrolls the note. */
  scroller: () => HTMLElement | null
  takesCards: (columnKey: string) => boolean
  onDrop: (drop: CardDrop) => void
}): { drag: CardDrag | null; begin: (rowId: string, columnKey: string, event: ReactPointerEvent) => void } {
  const [drag, setDrag] = useState<CardDrag | null>(null)
  const live = useRef({ scroller, takesCards, onDrop })
  live.current = { scroller, takesCards, onDrop }
  const stop = useRef<(() => void) | null>(null)

  useEffect(() => () => stop.current?.(), [])

  const begin = useCallback(
    (rowId: string, columnKey: string, event: ReactPointerEvent) => {
      if (event.button !== 0) return
      const card = event.currentTarget as HTMLElement
      stop.current?.()
      const touch = event.pointerType === "touch"
      const session: Session = { id: rowId, columnKey, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, started: false, armed: !touch, place: null, stale: false, frame: 0 }
      let release: (() => void) | null = null
      const hold = touch
        ? window.setTimeout(() => {
            session.armed = true
            release = holdTouchScroll()
          }, TOUCH_HOLD_MS)
        : undefined
      const start = card.getBoundingClientRect()
      const offsetX = event.clientX - start.left
      const offsetY = event.clientY - start.top

      const moveGhost = () => {
        const ghost = ghostRef.current
        if (ghost) ghost.style.transform = `translate(${String(session.x - offsetX)}px, ${String(session.y - offsetY)}px)`
      }

      const update = () => {
        session.stale = false
        const board = boardRef.current
        if (!board) return
        // The scroller of the columns, since a wide board reaches past the text column the board sits in.
        const columns = sideScrollerRef.current ?? board
        const over = overDropArea(session.x, session.y, columns.getBoundingClientRect(), [live.current.scroller()?.getBoundingClientRect()])
        const place = over ? boardDropPlace(measure(board, live.current.takesCards), session.x, session.y, { id: rowId, columnKey }) : null
        session.place = place
        setDrag((current) => {
          if (!current) return current
          const same = current.place?.columnKey === place?.columnKey && current.place?.index === place?.index && current.place?.lineTop === place?.lineTop
          return same ? current : { ...current, place }
        })
      }

      const tick = () => {
        let moved = false
        const element = live.current.scroller()
        if (element) {
          const rect = element.getBoundingClientRect()
          const delta = autoScrollDelta(session.y, rect.top, rect.bottom)
          if (delta !== 0) {
            const before = element.scrollTop
            element.scrollTop += delta
            moved ||= element.scrollTop !== before
          }
        }
        const side = sideScrollerRef.current
        if (side && side.scrollWidth > side.clientWidth) {
          const rect = side.getBoundingClientRect()
          const delta = autoScrollDelta(session.x, rect.left, rect.right)
          if (delta !== 0) {
            const before = side.scrollLeft
            side.scrollLeft += delta
            moved ||= side.scrollLeft !== before
          }
        }
        // The cards are measured once a frame at most, however often the pointer moves.
        if (moved || session.stale) update()
        moveGhost()
        session.frame = requestAnimationFrame(tick)
      }

      const onMove = (move: PointerEvent) => {
        if (session.started && (move.buttons & 1) === 0) {
          finish()
          return
        }
        session.x = move.clientX
        session.y = move.clientY
        if (!session.started) {
          if (Math.hypot(session.x - session.startX, session.y - session.startY) < THRESHOLD) return
          if (!session.armed) {
            finish()
            return
          }
          session.started = true
          document.body.style.userSelect = "none"
          window.getSelection()?.removeAllRanges()
          setDrag({ id: rowId, columnKey, place: null, left: start.left, top: start.top, width: start.width })
          session.frame = requestAnimationFrame(tick)
        }
        moveGhost()
        session.stale = true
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
        // The click that ends a drag is not a press on the card.
        if (session.started) {
          const swallow = (click: MouseEvent) => click.stopPropagation()
          window.addEventListener("click", swallow, { capture: true, once: true })
          window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0)
        }
      }
      const onUp = () => {
        if (session.started && session.stale) update()
        const { started, place } = session
        finish()
        if (started && place && !place.unchanged) live.current.onDrop({ rowId, sourceColumnKey: columnKey, place })
      }
      const onCancel = () => finish()
      // In the capture phase and stopped, so the side peek behind the board does not take the Escape.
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
    [boardRef, sideScrollerRef, ghostRef],
  )

  return { drag, begin }
}
