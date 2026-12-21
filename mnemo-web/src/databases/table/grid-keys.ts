/** Keyboard handling for the table grid. Group header rows are not in the layout. */

export interface GridPosition {
  readonly rowId: string
  readonly columnId: string
}

export interface GridState {
  readonly active: GridPosition | null
  /** The other corner of a range. Absent for a single cell. Stored as ids to survive scrolling and refetches. */
  readonly anchor?: GridPosition | null
  /** Every shown cell is selected. The active cell does not move. */
  readonly all?: boolean
  readonly editing: boolean
}

/** Indexes into the layout. Both ends are included. */
export interface GridRange {
  readonly rowFrom: number
  readonly rowTo: number
  readonly columnFrom: number
  readonly columnTo: number
}

/** Null without an active cell. Only the active cell if the anchor is missing or no longer in the layout. */
export function rangeOf(state: GridState, layout: GridLayout): GridRange | null {
  const position = indexOfActive(state, layout)
  if (!position) return null
  if (state.all) return { rowFrom: 0, rowTo: layout.rowIds.length - 1, columnFrom: 0, columnTo: layout.columnIds.length - 1 }
  const other = state.anchor
    ? { row: layout.rowIds.indexOf(state.anchor.rowId), column: layout.columnIds.indexOf(state.anchor.columnId) }
    : null
  const corner = other && other.row !== -1 && other.column !== -1 ? other : position
  return {
    rowFrom: Math.min(corner.row, position.row),
    rowTo: Math.max(corner.row, position.row),
    columnFrom: Math.min(corner.column, position.column),
    columnTo: Math.max(corner.column, position.column),
  }
}

export function collapsed(state: GridState): GridState {
  return { active: state.active, anchor: undefined, editing: state.editing }
}

export function isMultiCell(range: GridRange | null): boolean {
  return range !== null && (range.rowFrom !== range.rowTo || range.columnFrom !== range.columnTo)
}

/** Keeps the anchor to grow the range. A new anchor is the previously active cell. */
function extend(state: GridState, layout: GridLayout, row: number, column: number): GridState {
  const anchor = state.anchor && layout.rowIds.includes(state.anchor.rowId) && layout.columnIds.includes(state.anchor.columnId) ? state.anchor : state.active
  return { active: { rowId: layout.rowIds[row], columnId: layout.columnIds[column] }, anchor, editing: false }
}

export function rangeBetween(anchor: GridPosition, active: GridPosition): GridState {
  return { active, anchor: anchor.rowId === active.rowId && anchor.columnId === active.columnId ? undefined : anchor, editing: false }
}

export interface GridLayout {
  /** Row ids in display order without group headers. */
  readonly rowIds: readonly string[]
  readonly columnIds: readonly string[]
  /** The only column the grid edits itself. Null when the view has none. */
  readonly titleColumnId: string | null
  readonly editable: boolean
  /** The first row on screen. Arrow, Home and End go there when no cell is active. */
  readonly startRow?: number
}

export interface GridKeyInput {
  readonly key: string
  readonly shift: boolean
  /** Ctrl, or Cmd on a Mac. */
  readonly primary: boolean
  /** Alt, or Ctrl on a Mac. The grid ignores these. */
  readonly other: boolean
}

export type GridEffect =
  | { readonly kind: "open"; readonly rowId: string }
  /** `seed` is the typed character that opened the editor. Null starts from the stored title. */
  | { readonly kind: "edit"; readonly seed: string | null }
  | { readonly kind: "commit" }
  | { readonly kind: "cancel" }
  /** Shift+Space selects or unselects the active cell's row. */
  | { readonly kind: "select"; readonly rowId: string }

export interface GridResult {
  readonly state: GridState
  /** True when the grid used the key. The caller then stops it from propagating. */
  readonly handled: boolean
  readonly effects: readonly GridEffect[]
}

/** The DOM id for `aria-activedescendant`. Ids cannot contain spaces and a text group key can. */
export const cellId = (gridId: string, rowId: string, columnId: string) => `${gridId}-${rowId}-${columnId}`

export const IDLE: GridState = { active: null, anchor: undefined, editing: false }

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
  return { active: { rowId: layout.rowIds[row], columnId: layout.columnIds[column] }, anchor: undefined, editing: false }
}

/** Null when there is no active cell or it is no longer in the table. */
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
    if (key === "Enter" && !input.primary) {
      // Enter moves down to let you fill a column from the keyboard.
      const next = input.shift ? position.row : clamp(position.row + 1, layout.rowIds.length - 1)
      return resultOf(at(layout, next, position.column), true, [{ kind: "commit" }])
    }
    if (key === "Escape") return resultOf({ ...state, editing: false }, true, [{ kind: "cancel" }])
    if (key === "Tab") {
      const moved = reduceGridKey({ ...state, editing: false }, input, layout)
      // Past the last cell Tab is unhandled and must carry no effects. The caller finishes the edit.
      if (!moved.handled) return resultOf({ ...state, editing: false }, false)
      return resultOf(moved.state, true, [{ kind: "commit" }, ...moved.effects])
    }
    return resultOf(state, false)
  }

  if (key === "Escape") {
    if (position && rangeOf(state, layout) && isMultiCell(rangeOf(state, layout))) return resultOf(collapsed(state))
    // With nothing to clear the key is not the grid's, so it reaches whatever sits behind it.
    return state.active ? resultOf(IDLE, true, position ? [{ kind: "select", rowId: layout.rowIds[position.row] }] : []) : resultOf(state, false)
  }
  if (input.other) return resultOf(state, false)

  const move = MOVES[key]
  if (position && key.toLowerCase() === "a" && input.primary && !input.shift) return resultOf({ active: state.active, all: true, editing: false })
  if (move && position && (input.shift || input.primary)) {
    // Shift extends the range. Ctrl goes to the edge.
    const toEdge = input.primary
    const row = toEdge && move[0] !== 0 ? (move[0] < 0 ? 0 : rows - 1) : clamp(position.row + move[0], rows - 1)
    const column = toEdge && move[1] !== 0 ? (move[1] < 0 ? 0 : columns - 1) : clamp(position.column + move[1], columns - 1)
    return resultOf(input.shift ? extend(state, layout, row, column) : at(layout, row, column))
  }
  if (move && !input.primary) {
    if (!position) return resultOf(at(layout, first, 0))
    return resultOf(at(layout, clamp(position.row + move[0], rows - 1), clamp(position.column + move[1], columns - 1)))
  }
  if ((key === "Home" || key === "End") && input.shift && !input.primary && position) {
    return resultOf(extend(state, layout, position.row, key === "Home" ? 0 : columns - 1))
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
    // Tab past either end leaves the grid.
    if (row < 0 || row >= rows) return resultOf(IDLE, false)
    return resultOf(at(layout, row, column))
  }
  if (key === "Enter") {
    if (!position) return resultOf(state, false)
    if (input.primary) return resultOf(state, true, [{ kind: "open", rowId: layout.rowIds[position.row] }])
    if (layout.columnIds[position.column] === layout.titleColumnId && layout.editable) {
      return resultOf({ ...collapsed(state), editing: true }, true, [{ kind: "edit", seed: null }])
    }
    return resultOf(collapsed(state))
  }
  if (position && isPrintable(input) && layout.editable && layout.columnIds[position.column] === layout.titleColumnId) {
    return resultOf({ ...collapsed(state), editing: true }, true, [{ kind: "edit", seed: key }])
  }
  return resultOf(state, false)
}

export function scrollToReveal(start: number, size: number, scroll: number, viewport: number, inset = 0): number {
  if (start < scroll + inset) return Math.max(0, start - inset)
  if (start + size > scroll + viewport) return start + size - viewport
  return scroll
}
