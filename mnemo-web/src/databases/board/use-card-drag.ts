/** Drags board cards with pointer events. The drag copy moves through its style to avoid re-rendering the board. */

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import { usePressDrag, type Point } from "../layout/use-press-drag"
import { autoScrollDelta, overDropArea } from "../table/row-drag"
import { boardDropPlace, CARD_GAP, type BoardDropPlace, type ColumnBox } from "./board-drag"

export interface CardDrag {
  readonly id: string
  readonly columnKey: string
  readonly place: BoardDropPlace | null
  /** Start position of the drag copy and the card's width. */
  readonly left: number
  readonly top: number
  readonly width: number
}

export interface CardDrop {
  readonly rowId: string
  readonly sourceColumnKey: string
  readonly place: BoardDropPlace
}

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
  /** The copy that follows the pointer. */
  ghostRef: RefObject<HTMLElement | null>
  /** The element that scrolls the note. */
  scroller: () => HTMLElement | null
  takesCards: (columnKey: string) => boolean
  onDrop: (drop: CardDrop) => void
}): { drag: CardDrag | null; begin: (rowId: string, columnKey: string, event: ReactPointerEvent) => void } {
  const [drag, setDrag] = useState<CardDrag | null>(null)
  const live = useRef({ scroller, takesCards, onDrop })
  live.current = { scroller, takesCards, onDrop }
  const follow = usePressDrag()

  const begin = useCallback(
    (rowId: string, columnKey: string, event: ReactPointerEvent) => {
      if (event.button !== 0) return
      const start = event.currentTarget.getBoundingClientRect()
      const offsetX = event.clientX - start.left
      const offsetY = event.clientY - start.top
      let started = false
      let place: BoardDropPlace | null = null
      /** The pointer moved since the drop place was last computed. */
      let stale = false

      const moveGhost = (at: Point) => {
        const ghost = ghostRef.current
        if (ghost) ghost.style.transform = `translate(${String(at.x - offsetX)}px, ${String(at.y - offsetY)}px)`
      }

      const update = (at: Point) => {
        stale = false
        const board = boardRef.current
        if (!board) return
        // A wide board is wider than the note's text column. The column scroller is checked instead.
        const columns = sideScrollerRef.current ?? board
        const over = overDropArea(at.x, at.y, columns.getBoundingClientRect(), [live.current.scroller()?.getBoundingClientRect()])
        const next = over ? boardDropPlace(measure(board, live.current.takesCards), at.x, at.y, { id: rowId, columnKey }) : null
        place = next
        setDrag((current) => {
          if (!current) return current
          const same = current.place?.columnKey === next?.columnKey && current.place?.index === next?.index && current.place?.lineTop === next?.lineTop
          return same ? current : { ...current, place: next }
        })
      }

      follow(event, {
        onStart: () => {
          started = true
          window.getSelection()?.removeAllRanges()
          setDrag({ id: rowId, columnKey, place: null, left: start.left, top: start.top, width: start.width })
        },
        onMove: (at) => {
          moveGhost(at)
          stale = true
        },
        onFrame: (at) => {
          let moved = false
          const element = live.current.scroller()
          if (element) {
            const rect = element.getBoundingClientRect()
            const delta = autoScrollDelta(at.y, rect.top, rect.bottom)
            if (delta !== 0) {
              const before = element.scrollTop
              element.scrollTop += delta
              moved ||= element.scrollTop !== before
            }
          }
          const side = sideScrollerRef.current
          if (side && side.scrollWidth > side.clientWidth) {
            const rect = side.getBoundingClientRect()
            const delta = autoScrollDelta(at.x, rect.left, rect.right)
            if (delta !== 0) {
              const before = side.scrollLeft
              side.scrollLeft += delta
              moved ||= side.scrollLeft !== before
            }
          }
          // Measures cards at most once per frame.
          if (moved || stale) update(at)
          moveGhost(at)
        },
        onEnd: (how, at) => {
          if (how === "drop" && stale) update(at)
          setDrag(null)
          // Stop the click that fires after a drag.
          if (started) {
            const swallow = (click: MouseEvent) => click.stopPropagation()
            window.addEventListener("click", swallow, { capture: true, once: true })
            window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0)
          }
          if (how === "drop" && place && !place.unchanged) live.current.onDrop({ rowId, sourceColumnKey: columnKey, place })
        },
      })
    },
    [boardRef, sideScrollerRef, ghostRef, follow],
  )

  return { drag, begin }
}
