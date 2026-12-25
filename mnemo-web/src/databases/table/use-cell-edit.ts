/** Opens, saves and closes the edit of the active cell. Titles are edited in the row and other cells in `CellEditor`. */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"

import type { Property } from "../model/schema"
import type { ViewGroupResult } from "../view/engine"
import type { EditorClose, EditorCommit } from "./cell-editing"
import { editKindOf } from "./cell-keys"
import { IDLE, indexOfActive, reduceGridKey, sameCell, type GridLayout, type GridPosition, type GridState } from "./grid-keys"
import { layoutFromScreen, type LiveGrid } from "./live-grid"

export function useCellEdit({
  gridRef,
  live,
  stateRef,
  setGrid,
  setFrozen,
  layout,
  propertyOf,
  onSetTitle,
}: {
  gridRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  setGrid: (next: GridState) => void
  setFrozen: (groups: readonly ViewGroupResult[]) => void
  layout: GridLayout
  propertyOf: (columnId: string) => Property | undefined
  onSetTitle: (noteId: string, title: string) => void
}) {
  const [seed, setSeed] = useState<string | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const draft = useRef("")
  // The title before editing, used to detect changes.
  const original = useRef("")
  const editorCommit = useRef<EditorCommit>({ current: null }).current

  // Saves the draft like leaving the field does.
  const finishEdit = useCallback(
    (next: GridState) => {
      const current = stateRef.current
      const pending = editorCommit.current
      editorCommit.current = null
      setGrid(next)
      pending?.()
      if (!current.editing || !current.active) return
      if (current.active.columnId !== live.current.layout.titleColumnId) return
      const title = draft.current.trim()
      if (title !== original.current.trim()) onSetTitle(current.active.rowId, title)
    },
    [live, stateRef, onSetTitle, setGrid, editorCommit],
  )

  // Save the edit if the active row disappears because it was collapsed, filtered out or trashed.
  useEffect(() => {
    if (stateRef.current.active && !indexOfActive(stateRef.current, layout)) finishEdit(IDLE)
  }, [stateRef, layout, finishEdit])

  /** Starts a title edit for a grid state that is already set. */
  const loadTitle = useCallback(
    (rowId: string | undefined, typed: string | null) => {
      original.current = live.current.rowOf.get(rowId ?? "")?.title ?? ""
      draft.current = typed ?? original.current
      setSeed(typed)
      setCaret(null)
    },
    [live],
  )

  /** Saves the edit of a cell that a key has already left. */
  const saveEdit = useCallback(
    (active: GridPosition | null) => {
      const pending = editorCommit.current
      editorCommit.current = null
      pending?.()
      if (!active || active.columnId !== live.current.layout.titleColumnId) return
      const title = draft.current.trim()
      if (title !== original.current.trim()) onSetTitle(active.rowId, title)
    },
    [live, onSetTitle, editorCommit],
  )

  // `typed` replaces the stored value like a key press does. Empty starts from the stored value.
  const onEditStart = useCallback(
    (cell: GridPosition, typed: string, at: number | null = null, replace = false) => {
      if (!live.current.layout.editable) return
      const current = stateRef.current
      if (current.editing && sameCell(live.current.layout, current.active, cell)) return
      if (cell.columnId !== live.current.layout.titleColumnId) {
        const kind = editKindOf(propertyOf(cell.columnId))
        if (kind === "none" || kind === "toggle" || !live.current.cellEditing) return
        finishEdit(current.editing ? { ...current, editing: false } : current)
        // Seed "" keeps the value and selects it.
        setSeed(typed === "" ? (replace ? "" : null) : typed)
        setFrozen(live.current.groups)
        setGrid({ active: cell, editing: true })
        return
      }
      finishEdit(current.editing ? { ...current, editing: false } : current)
      original.current = live.current.rowOf.get(cell.rowId)?.title ?? ""
      draft.current = typed === "" ? original.current : typed
      setSeed(typed === "" ? null : typed)
      setCaret(typed === "" ? at : null)
      setGrid({ active: cell, editing: true })
    },
    [live, stateRef, setGrid, setFrozen, finishEdit, propertyOf],
  )

  const closeEditor = useCallback(
    (how: EditorClose) => {
      const current = stateRef.current
      if (!current.editing) return
      if (how === "outside-grid") {
        finishEdit(IDLE)
        return
      }
      const idle = { ...current, editing: false }
      finishEdit(idle)
      // Enter in a text field moves down like it does in a title. A picker stays where it is.
      const down = how === "enter" && current.active !== null && editKindOf(propertyOf(current.active.columnId)) === "field"
      if (down || how === "tab" || how === "shift-tab") {
        const moved = reduceGridKey(idle, { key: down ? "ArrowDown" : "Tab", shift: how === "shift-tab", primary: false, other: false }, layoutFromScreen(live.current))
        if (moved.handled) setGrid(moved.state)
      }
      // Clicking another cell already focuses the grid. Only keys need focus restored.
      if (how !== "outside-cell") gridRef.current?.focus({ preventScroll: true })
    },
    [gridRef, live, stateRef, finishEdit, propertyOf, setGrid],
  )

  const onDraft = useCallback((value: string) => {
    draft.current = value
  }, [])

  const onEditBlur = useCallback(() => {
    const current = stateRef.current
    if (current.editing) finishEdit({ ...current, editing: false })
  }, [stateRef, finishEdit])

  return { seed, caret, editorCommit, finishEdit, loadTitle, saveEdit, onEditStart, closeEditor, onDraft, onEditBlur }
}
