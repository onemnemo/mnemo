/** Text that arrives while the grid has focus and no field is open. */

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"

import type { Property } from "../model/schema"
import { editKindOf } from "./cell-keys"
import type { GridPosition, GridState } from "./grid-keys"
import type { LiveGrid } from "./live-grid"

export function useTypedText({
  gridRef,
  live,
  stateRef,
  buffering,
  pendingEdit,
  entryIndexOf,
  propertyOf,
  onEditStart,
  onEditStarted,
}: {
  gridRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  buffering: boolean
  pendingEdit: string | null
  entryIndexOf: ReadonlyMap<string, number>
  propertyOf: (columnId: string) => Property | undefined
  onEditStart: (cell: GridPosition, typed: string) => void
  onEditStarted: () => void
}) {
  const typedWhileWaiting = useRef("")
  useLayoutEffect(() => {
    if (!buffering) return
    typedWhileWaiting.current = ""
    gridRef.current?.focus({ preventScroll: true })
  }, [gridRef, buffering])

  // A layout effect opens the field in the same frame. A key pressed in between would be lost.
  useLayoutEffect(() => {
    if (pendingEdit === null || !entryIndexOf.has(pendingEdit)) return
    const { titleColumnId } = live.current.layout
    if (titleColumnId !== null) onEditStart({ rowId: pendingEdit, columnId: titleColumnId }, typedWhileWaiting.current)
    typedWhileWaiting.current = ""
    onEditStarted()
  }, [live, pendingEdit, entryIndexOf, onEditStart, onEditStarted])

  // Dictation, the emoji panel and touch keyboards send text with no key press. The browser sends it to the old
  // selection in the note. While the grid has focus, the text opens the active cell or is dropped.
  useEffect(() => {
    const onBeforeInput = (event: InputEvent) => {
      const grid = gridRef.current
      if (!grid || document.activeElement !== grid || event.isComposing || event.inputType !== "insertText") return
      if (event.target instanceof Node && grid.contains(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      const text = event.data ?? ""
      if (live.current.buffering) {
        typedWhileWaiting.current += text
        return
      }
      const current = stateRef.current
      const shown = live.current.layout
      if (text === "" || current.editing || !current.active || !shown.editable) return
      const kind = editKindOf(propertyOf(current.active.columnId))
      if (current.active.columnId !== shown.titleColumnId && kind !== "field") return
      onEditStart(current.active, text)
    }
    window.addEventListener("beforeinput", onBeforeInput, true)
    return () => window.removeEventListener("beforeinput", onBeforeInput, true)
  }, [gridRef, live, stateRef, onEditStart, propertyOf])

  return typedWhileWaiting
}
