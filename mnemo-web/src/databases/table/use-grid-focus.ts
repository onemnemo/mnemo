/** Focus of the grid, also when it leaves for the side peek and comes back. */

import { useCallback, useEffect, useRef, type FocusEvent, type RefObject } from "react"

import { IDLE, indexOfActive, reduceGridKey, rowIndexOf, type GridPosition, type GridState } from "./grid-keys"
import { layoutFromScreen, type LiveGrid } from "./live-grid"

export function useGridFocus({
  gridRef,
  gridId,
  live,
  stateRef,
  setGrid,
  finishEdit,
  peeked,
  rowEntries,
  entryIndexOf,
  revealEntry,
  onOpenRow,
}: {
  gridRef: RefObject<HTMLElement | null>
  gridId: string
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  setGrid: (next: GridState) => void
  finishEdit: (next: GridState) => void
  peeked: string | null
  /** The entry index of each row. */
  rowEntries: readonly number[]
  entryIndexOf: ReadonlyMap<string, number>
  revealEntry: (entry: number) => void
  onOpenRow: (noteId: string) => void
}) {
  // The cell a row was opened from. It becomes active again when focus returns from the peek.
  const openedFrom = useRef<GridPosition | null>(null)

  const openRow = useCallback(
    (rowId: string, groupKey: string) => {
      // The button took focus. Give it back to the grid with this row active.
      const titleColumn = live.current.layout.titleColumnId
      const next = titleColumn === null ? null : { rowId, groupKey, columnId: titleColumn }
      if (next) setGrid({ active: next, editing: false })
      gridRef.current?.focus({ preventScroll: true })
      // Set after focus() because onFocus clears it.
      openedFrom.current = next
      onOpenRow(rowId)
    },
    [gridRef, live, onOpenRow, setGrid],
  )

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    // Remove the selection in the note's editor. It would receive text meant for a cell.
    window.getSelection()?.removeAllRanges()
    // Reactivate the cell the row was opened from.
    const returning = openedFrom.current
    openedFrom.current = null
    if (returning && !stateRef.current.active && indexOfActive({ active: returning, editing: false }, live.current.layout)) {
      setGrid({ active: returning, editing: false })
      return
    }
    // Only keyboard focus picks a cell.
    if (stateRef.current.active) return
    let keyboard = false
    try {
      keyboard = event.currentTarget.matches(":focus-visible")
    } catch {
      keyboard = false
    }
    if (!keyboard) return
    setGrid(reduceGridKey(stateRef.current, { key: "ArrowDown", shift: false, primary: false, other: false }, layoutFromScreen(live.current)).state)
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    // Focus moved within a cell editor or its menu. The editor decides when to close.
    if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-database-editor]")?.getAttribute("data-database-editor") === gridId) return
    finishEdit(IDLE)
  }

  // Stepping through rows in the peek scrolls to the row. Focus later returns to it.
  const revealRef = useRef(revealEntry)
  revealRef.current = revealEntry
  useEffect(() => {
    if (peeked === null || !entryIndexOf.has(peeked)) return
    const from = openedFrom.current
    const columnId = from?.columnId ?? live.current.layout.titleColumnId
    const groupKey = from?.rowId === peeked ? from.groupKey : undefined
    if (columnId !== null) {
      openedFrom.current = { rowId: peeked, groupKey, columnId }
      const { active, editing } = stateRef.current
      if (active && !editing && active.rowId !== peeked) setGrid({ active: openedFrom.current, editing: false })
    }
    revealRef.current(rowEntries[rowIndexOf(live.current.layout, { rowId: peeked, groupKey })])
    // Only react to stepping. Do not follow a row that moves while the peek is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peeked])

  return { openedFrom, openRow, onFocus, onBlur }
}
