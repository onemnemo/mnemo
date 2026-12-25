import type { KeyboardEvent, RefObject } from "react"
import { flushSync } from "react-dom"

import { isComposingKey } from "@/lib/composing"

import type { Property } from "../model/schema"
import { cellKeyAction, editKindOf, keyInputOf, type CellKeyAction } from "./cell-keys"
import { isMultiCell, rangeOf, reduceGridKey, type GridEffect, type GridPosition, type GridState } from "./grid-keys"
import { layoutFromScreen, type LiveGrid } from "./live-grid"
import { planClear, planFill, type PlanInput } from "./range-plan"
import type { RowOps } from "./row-menu"
import { toggleId } from "./row-select"

export interface GridKeyContext {
  gridRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  setGrid: (next: GridState) => void
  finishEdit: (next: GridState) => void
  loadTitle: (rowId: string | undefined, typed: string | null) => void
  saveEdit: (active: GridPosition | null) => void
  onEditStart: (cell: GridPosition, typed: string, at?: number | null, replace?: boolean) => void
  follow: (rowId: string, columnId: string) => void
  propertyOf: (columnId: string) => Property | undefined
  planInput: () => PlanInput
  /** The row a Shift+click on a checkbox extends from. */
  anchor: RefObject<string | null>
  openedFrom: RefObject<GridPosition | null>
  typedWhileWaiting: RefObject<string>
  ops: RowOps | null
  openActiveMenu: () => void
  onOpenRow: (noteId: string) => void
  onSelectionChange: (next: ReadonlySet<string>) => void
}

function runEffects(effects: readonly GridEffect[], previous: GridState, context: GridKeyContext): void {
  const { live, loadTitle, saveEdit, anchor, openedFrom, onOpenRow, onSelectionChange } = context
  for (const effect of effects) {
    if (effect.kind === "edit") {
      loadTitle(previous.active?.rowId, effect.seed)
    } else if (effect.kind === "commit" || effect.kind === "cancel") {
      // Escape also keeps the text. An edit cannot be cancelled.
      saveEdit(previous.active)
    } else if (effect.kind === "open") {
      openedFrom.current = previous.active
      onOpenRow(effect.rowId)
    } else if (effect.kind === "tick" && live.current.canEdit) {
      anchor.current = effect.rowId
      onSelectionChange(toggleId(live.current.selection, effect.rowId))
    }
  }
}

function runCellAction(action: CellKeyAction, cell: GridPosition, context: GridKeyContext): boolean {
  const { live, onEditStart, follow } = context
  const { rowId, columnId } = cell
  const writes = live.current.cellEditing?.writes
  if (action.kind === "edit") onEditStart(cell, action.seed ?? "")
  else if (action.kind === "follow") follow(rowId, columnId)
  else if (action.kind === "toggle") writes?.toggle(rowId, columnId)
  else if (action.kind === "clear") writes?.clear(rowId, columnId)
  return true
}

/** The grid's keys. `reduceGridKey` moves the active cell and `cellKeyAction` acts on it. */
export function onGridKeyDown(event: KeyboardEvent<HTMLElement>, context: GridKeyContext): void {
  const { gridRef, live, stateRef, setGrid, finishEdit, onEditStart, propertyOf, planInput, typedWhileWaiting, ops, openActiveMenu, onSelectionChange } = context
  // Buffer keys typed before the new row's title field exists.
  if (live.current.awaitingRow && event.target === event.currentTarget && !isComposingKey(event)) {
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey
    if (plain && event.key.length === 1) {
      event.preventDefault()
      event.stopPropagation()
      typedWhileWaiting.current += event.key
      return
    }
    if (plain && event.key === "Backspace") {
      event.preventDefault()
      event.stopPropagation()
      typedWhileWaiting.current = typedWhileWaiting.current.slice(0, -1)
      return
    }
  }
  // Escape clears the selected rows unless a cell is being edited.
  if (
    event.key === "Escape" &&
    live.current.selection.size > 0 &&
    !stateRef.current.editing &&
    event.target instanceof Node &&
    event.currentTarget.contains(event.target)
  ) {
    event.preventDefault()
    event.stopPropagation()
    onSelectionChange(new Set())
    return
  }
  // The row controls are not in the tab order. These keys open the menu instead.
  if (
    ops &&
    event.target === event.currentTarget &&
    !stateRef.current.editing &&
    stateRef.current.active &&
    (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
  ) {
    event.preventDefault()
    event.stopPropagation()
    openActiveMenu()
    return
  }
  const idle = stateRef.current
  if (event.target === event.currentTarget && !idle.editing && idle.active && !live.current.awaitingRow) {
    const property = propertyOf(idle.active.columnId)
    // An input method starts composing on this key. Open the field now to receive the text.
    if (isComposingKey(event)) {
      const kind = editKindOf(property)
      if (live.current.layout.editable && (property?.type === "title" || kind === "field")) {
        const { active } = idle
        flushSync(() => onEditStart(active, "", null, true))
      }
      return
    }
    const multi = rangeOf(stateRef.current, live.current.layout)
    const keyInput = keyInputOf(event)
    // Ctrl+D fills a range down. On a single cell it duplicates the row. The view handles selected rows.
    const duplicates = keyInput.primary && !keyInput.shift && !keyInput.other && event.key.toLowerCase() === "d"
    if (duplicates && !isMultiCell(multi) && ops && live.current.selection.size === 0) {
      event.preventDefault()
      event.stopPropagation()
      ops.duplicate(idle.active.rowId)
      return
    }
    if (isMultiCell(multi) && multi && live.current.selection.size === 0 && live.current.layout.editable && live.current.cellEditing) {
      const clearKey = !keyInput.primary && !keyInput.other && (event.key === "Delete" || event.key === "Backspace")
      if (clearKey || duplicates) {
        event.preventDefault()
        event.stopPropagation()
        void live.current.cellEditing.writes.applyPlan(
          clearKey ? planClear(multi, planInput(), live.current.layout.titleColumnId) : planFill(multi, planInput()),
          clearKey ? "clear" : "fill",
        )
        return
      }
    }
    // With rows selected the view handles Delete.
    if (live.current.selection.size > 0 && !keyInput.primary && !keyInput.other && !keyInput.shift && (event.key === "Delete" || event.key === "Backspace")) return
    // Holding Delete after trashing rows must not clear the active cell.
    if (event.repeat && (event.key === "Delete" || event.key === "Backspace")) return
    const action = cellKeyAction(property, keyInput, live.current.layout.editable && live.current.cellEditing !== null)
    // Holding the key toggles a checkbox only once.
    const held = event.repeat && action?.kind === "toggle"
    if (held || (action && runCellAction(action, idle.active, context))) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
  }
  // Buttons inside the grid, such as the group toggle, handle their own keys.
  if (event.target !== event.currentTarget && !(event.target instanceof HTMLInputElement)) return
  // Events from portaled header menus still bubble here.
  if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return
  if (isComposingKey(event)) return
  const previous = stateRef.current
  const result = reduceGridKey(previous, keyInputOf(event), layoutFromScreen(live.current))
  // Holding the key selects the row only once.
  if (event.repeat && result.effects.some((effect) => effect.kind === "tick")) {
    event.preventDefault()
    return
  }
  if (!result.handled) {
    // Tab from the last cell ends the edit. The browser then moves focus.
    if (previous.editing && !result.state.editing) finishEdit(result.state)
    // Escape with nothing active blurs the grid so it does not trap the key.
    if (event.key === "Escape") gridRef.current?.blur()
    return
  }
  event.preventDefault()
  event.stopPropagation()
  setGrid(result.state)
  if ((result.state.anchor || result.state.all) && live.current.selection.size > 0) live.current.onSelectionChange(new Set())
  runEffects(result.effects, previous, context)
  if (previous.editing && !result.state.editing) gridRef.current?.focus({ preventScroll: true })
}
