/** Row dragging with pointer events. The list is read from a ref so a drag goes on while the rows change. */

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import { usePressDrag, type Point } from "../layout/use-press-drag"
import { autoScrollDelta, dropPlace, overDropArea, slotAt, type DragItem, type DropOptions, type DropPlace, type RowMove } from "./row-drag"
import { GUTTER_WIDTH } from "./RowGutter"
import { ROW_HEIGHT } from "./use-window"

export interface RowDrag {
  readonly id: string
  readonly place: DropPlace | null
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
  onClick: (rowId: string, groupKey: string) => void
}): { drag: RowDrag | null; begin: (rowId: string, groupKey: string, event: ReactPointerEvent) => void } {
  const [drag, setDrag] = useState<RowDrag | null>(null)
  const live = useRef({ items, options, scroller, onDrop, onClick })
  live.current = { items, options, scroller, onDrop, onClick }
  const follow = usePressDrag()

  const begin = useCallback(
    (rowId: string, groupKey: string, event: ReactPointerEvent) => {
      if (event.button !== 0) return
      // Stops the press from selecting text in the note.
      event.preventDefault()
      let place: DropPlace | null = null

      const update = (at: Point) => {
        const body = bodyRef.current
        if (!body) return
        const { items: list, options: drop } = live.current
        const box = body.getBoundingClientRect()
        const shown = body.parentElement?.getBoundingClientRect() ?? box
        // The drag handles are in the left margin. Include it in the drop area.
        const area = { left: Math.max(box.left, shown.left) - GUTTER_WIDTH, right: Math.min(box.right, shown.right), top: box.top, bottom: box.bottom }
        const over = overDropArea(at.x, at.y, area, [live.current.scroller()?.getBoundingClientRect()])
        const next = over ? dropPlace(list, slotAt(at.y - box.top, list.length, ROW_HEIGHT), rowId, drop, groupKey) : null
        place = next
        setDrag((current) =>
          current && current.place?.slot === next?.slot && current.place?.groupKey === next?.groupKey && current.place?.afterRowId === next?.afterRowId
            ? current
            : { id: rowId, place: next },
        )
      }

      follow(event, {
        onMove: update,
        onFrame: (at) => {
          const element = live.current.scroller()
          if (!element) return
          const rect = element.getBoundingClientRect()
          const delta = autoScrollDelta(at.y, rect.top, rect.bottom)
          if (delta === 0) return
          element.scrollTop += delta
          update(at)
        },
        onEnd: (how) => {
          setDrag(null)
          if (how === "click") live.current.onClick(rowId, groupKey)
          else if (how === "drop" && place) live.current.onDrop({ rowId, sourceGroupKey: groupKey, place })
        },
      })
    },
    [bodyRef, follow],
  )

  return { drag, begin }
}
