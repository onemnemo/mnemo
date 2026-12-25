/** Sets a range of selected cells. */

import { useCallback, useRef, type RefObject } from "react"

import { positionAt, rangeOf, type GridPosition, type GridState } from "./grid-keys"
import type { LiveGrid } from "./live-grid"

export function useCellRange({
  gridRef,
  live,
  stateRef,
  finishEdit,
}: {
  gridRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  finishEdit: (next: GridState) => void
}) {
  // A newly active cell that should not be scrolled into view. A press and a drag set it because scrolling would
  // move the cell from under the pointer. A pasted block and a selected column set it so the table stays in place.
  const quiet = useRef<GridPosition | null>(null)

  /** Setting a range clears the selected rows. Only one of the two can exist. */
  const setRange = useCallback(
    (next: GridState) => {
      finishEdit(next)
      if ((next.anchor || next.all) && live.current.selection.size > 0) live.current.onSelectionChange(new Set())
    },
    [live, finishEdit],
  )

  /** Shift+click on a header selects the column. Another one extends the range. */
  const selectColumn = useCallback(
    (columnId: string) => {
      const last = live.current.layout.rowIds.length - 1
      if (last < 0) return
      const current = stateRef.current
      const range = rangeOf(current, live.current.layout)
      const wholeColumns = current.anchor && range && range.rowFrom === 0 && range.rowTo === last
      const active = { ...positionAt(live.current.layout, 0, 0), columnId }
      quiet.current = active
      setRange({ active, anchor: { ...positionAt(live.current.layout, last, 0), columnId: wholeColumns ? current.anchor!.columnId : columnId }, editing: false })
      gridRef.current?.focus({ preventScroll: true })
    },
    [gridRef, live, stateRef, setRange],
  )

  return { quiet, setRange, selectColumn }
}
