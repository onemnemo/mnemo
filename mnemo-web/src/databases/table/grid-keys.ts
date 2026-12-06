/**
 * What a key does in the table grid, as a pure function of the grid's state and layout. Group header
 * rows are not in the layout, so a move steps over them. The component carries out the effects.
 */

export interface GridPosition {
  readonly rowId: string
  readonly columnId: string
}

export interface GridState {
  readonly active: GridPosition | null
  readonly editing: boolean
}

export interface GridLayout {
  /** Row ids in display order, group headers left out. */
  readonly rowIds: readonly string[]
  readonly columnIds: readonly string[]
  /** The title column, whose editor the grid runs itself. Null when the view has none. */
  readonly titleColumnId: string | null
  readonly editable: boolean
  /** The row an arrow, Home or End lands on when nothing is active: the first one on screen. */
  readonly startRow?: number
}

export interface GridKeyInput {
  readonly key: string
  readonly shift: boolean
  /** Ctrl, or Cmd on a Mac. */
  readonly primary: boolean
  /** Alt, or Ctrl on a Mac. Such a chord is not the grid's. */
  readonly other: boolean
}

export type GridEffect =
  | { readonly kind: "open"; readonly rowId: string }
  /** `seed` is the character that opened the editor, or null to start from the stored title. */
  | { readonly kind: "edit"; readonly seed: string | null }
  | { readonly kind: "commit" }
  | { readonly kind: "cancel" }
  /** Escape on an active cell leaves it and ticks its row. */
  | { readonly kind: "select"; readonly rowId: string }

export interface GridResult {
  readonly state: GridState
  /** The grid took the key, so the caller stops it reaching anything else. */
  readonly handled: boolean
  readonly effects: readonly GridEffect[]
}

/** The DOM id of a cell, for `aria-activedescendant`. */
export const cellId = (gridId: string, rowId: string, columnId: string) => `${gridId}-${rowId}-${columnId}`

export const IDLE: GridState = { active: null, editing: false }

const MOVES: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
}

const clamp = (value: number, last: number) => Math.min(Math.max(value, 0), last)

function resultOf(state: GridState, handled = true, effects: readonly GridEffect[] = []): GridResult {
  return { state, handled, effects }
}

function at(layout: GridLayout, row: number, column: number): GridState {
  return { active: { rowId: layout.rowIds[row], columnId: layout.columnIds[column] }, editing: false }
}

/** Where the active cell is in the layout, or null when there is none or it has left the table. */
export function indexOfActive(state: GridState, layout: GridLayout): { row: number; column: number } | null {
  if (!state.active) return null
  const row = layout.rowIds.indexOf(state.active.rowId)
  const column = layout.columnIds.indexOf(state.active.columnId)
  return row === -1 || column === -1 ? null : { row, column }
}

function isPrintable(input: GridKeyInput): boolean {
  return input.key.length === 1 && input.key !== " " && !input.primary && !input.other
}

export function reduceGridKey(state: GridState, input: GridKeyInput, layout: GridLayout): GridResult {
  const rows = layout.rowIds.length
  const columns = layout.columnIds.length
  if (rows === 0 || columns === 0) return resultOf(IDLE, false)
  const position = indexOfActive(state, layout)
  const first = Math.min(Math.max(layout.startRow ?? 0, 0), rows - 1)
  const { key } = input

  if (state.editing && position) {
    if (key === "Enter" && !input.primary) return resultOf({ ...state, editing: false }, true, [{ kind: "commit" }])
    if (key === "Escape") return resultOf({ ...state, editing: false }, true, [{ kind: "cancel" }])
    if (key === "Tab") {
      const moved = reduceGridKey({ ...state, editing: false }, input, layout)
      // Past the last cell the key is released; the caller finishes the edit itself, so no effect rides on an unhandled key.
      if (!moved.handled) return resultOf({ ...state, editing: false }, false)
      return resultOf(moved.state, true, [{ kind: "commit" }, ...moved.effects])
    }
    return resultOf(state, false)
  }

  if (key === "Escape") {
    // With nothing to clear the key is not the grid's, so it reaches whatever sits behind it.
    return state.active ? resultOf(IDLE, true, position ? [{ kind: "select", rowId: layout.rowIds[position.row] }] : []) : resultOf(state, false)
  }
  if (input.other) return resultOf(state, false)

  const move = MOVES[key]
  if (move && !input.primary) {
    if (!position) return resultOf(at(layout, first, 0))
    return resultOf(at(layout, clamp(position.row + move[0], rows - 1), clamp(position.column + move[1], columns - 1)))
  }
  if ((key === "Home" || key === "End") && !input.primary) {
    if (!position) return resultOf(at(layout, first, key === "Home" ? 0 : columns - 1))
    return resultOf(at(layout, position.row, key === "Home" ? 0 : columns - 1))
  }
  if (key === "Tab") {
    if (!position) return resultOf(state, false)
    const step = input.shift ? -1 : 1
    let row = position.row
    let column = position.column + step
    if (column >= columns) {
      row += 1
      column = 0
    } else if (column < 0) {
      row -= 1
      column = columns - 1
    }
    // Past either end the key is released, so Tab can leave the grid.
    if (row < 0 || row >= rows) return resultOf(IDLE, false)
    return resultOf(at(layout, row, column))
  }
  if (key === "Enter") {
    if (!position) return resultOf(state, false)
    if (input.primary) return resultOf(state, true, [{ kind: "open", rowId: layout.rowIds[position.row] }])
    if (layout.columnIds[position.column] === layout.titleColumnId && layout.editable) {
      return resultOf({ ...state, editing: true }, true, [{ kind: "edit", seed: null }])
    }
    return resultOf(state)
  }
  if (position && isPrintable(input) && layout.editable && layout.columnIds[position.column] === layout.titleColumnId) {
    return resultOf({ ...state, editing: true }, true, [{ kind: "edit", seed: key }])
  }
  return resultOf(state, false)
}

/** The scroll offset that brings a span fully into view, or the current one when it already is. */
export function scrollToReveal(start: number, size: number, scroll: number, viewport: number, inset = 0): number {
  if (start < scroll + inset) return Math.max(0, start - inset)
  if (start + size > scroll + viewport) return start + size - viewport
  return scroll
}
