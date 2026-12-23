/**
 * What a key does in the table grid, as a pure function of the grid's state and layout. Group header
 * rows are not in the layout, so a move steps over them. The component carries out the effects.
 */

export interface GridPosition {
  readonly rowId: string
  /** The group the row is shown in. A table grouped by a multi-select shows a row once for each option it holds. */
  readonly groupKey?: string
  readonly columnId: string
}

export interface GridState {
  readonly active: GridPosition | null
  /** The other corner of a range of cells, or absent for a single cell. Ids, so the range survives scrolling and refetches. */
  readonly anchor?: GridPosition | null
  /** Every shown cell is selected, and the active cell stays where it was. */
  readonly all?: boolean
  readonly editing: boolean
}

/** A range as indexes into the layout, both ends included. */
export interface GridRange {
  readonly rowFrom: number
  readonly rowTo: number
  readonly columnFrom: number
  readonly columnTo: number
}

/**
 * The rectangle between the anchor and the active cell in the current layout, or null when there is no
 * active cell. With no anchor, or an anchor that has left the layout, it is the active cell alone.
 */
export function rangeOf(state: GridState, layout: GridLayout): GridRange | null {
  const position = indexOfActive(state, layout)
  if (!position) return null
  if (state.all) return { rowFrom: 0, rowTo: layout.rowIds.length - 1, columnFrom: 0, columnTo: layout.columnIds.length - 1 }
  const other = state.anchor
    ? { row: rowIndexOf(layout, state.anchor), column: layout.columnIds.indexOf(state.anchor.columnId) }
    : null
  const corner = other && other.row !== -1 && other.column !== -1 ? other : position
  return {
    rowFrom: Math.min(corner.row, position.row),
    rowTo: Math.max(corner.row, position.row),
    columnFrom: Math.min(corner.column, position.column),
    columnTo: Math.max(corner.column, position.column),
  }
}

/** The state with its range let go and the active cell kept. */
export function collapsed(state: GridState): GridState {
  return { active: state.active, anchor: undefined, editing: state.editing }
}

/** True when the range holds more than the active cell. */
export function isMultiCell(range: GridRange | null): boolean {
  return range !== null && (range.rowFrom !== range.rowTo || range.columnFrom !== range.columnTo)
}

/** The state after the active cell moves to a cell, keeping the anchor so the range grows. The anchor starts at the cell that was active. */
function extend(state: GridState, layout: GridLayout, row: number, column: number): GridState {
  const anchor = state.anchor && layout.rowIds.includes(state.anchor.rowId) && layout.columnIds.includes(state.anchor.columnId) ? state.anchor : state.active
  return { active: positionAt(layout, row, column), anchor, editing: false }
}

/** A range from one cell to another, as Shift+click and a drag make it. */
export function rangeBetween(anchor: GridPosition, active: GridPosition): GridState {
  const one = anchor.rowId === active.rowId && anchor.groupKey === active.groupKey && anchor.columnId === active.columnId
  return { active, anchor: one ? undefined : anchor, editing: false }
}

export interface GridLayout {
  /** Row ids in display order, group headers left out. */
  readonly rowIds: readonly string[]
  /** The group each of `rowIds` is shown in. Left out, every row is there once. */
  readonly groupKeys?: readonly string[]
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
  /** Shift+Space ticks the active cell's row, or takes the tick away. */
  | { readonly kind: "tick"; readonly rowId: string }

export interface GridResult {
  readonly state: GridState
  /** The grid took the key, so the caller stops it reaching anything else. */
  readonly handled: boolean
  readonly effects: readonly GridEffect[]
}

/** The DOM id of a cell, for `aria-activedescendant`. An id takes no spaces, and a text group's key can have some. */
export const cellId = (gridId: string, groupKey: string, rowId: string, columnId: string) => `${gridId}-${groupKey.replace(/\s+/g, "_")}-${rowId}-${columnId}`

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
  return { active: positionAt(layout, row, column), anchor: undefined, editing: false }
}

export function positionAt(layout: GridLayout, row: number, column: number): GridPosition {
  return { rowId: layout.rowIds[row], groupKey: layout.groupKeys?.[row], columnId: layout.columnIds[column] }
}

/** The row's index in the group the position names, or its first one when it is no longer in that group, so a changed value does not lose the cell. */
export function rowIndexOf(layout: GridLayout, position: Omit<GridPosition, "columnId">): number {
  const { groupKeys } = layout
  const first = layout.rowIds.indexOf(position.rowId)
  if (first === -1 || !groupKeys || position.groupKey === undefined) return first
  for (let row = first; row !== -1; row = layout.rowIds.indexOf(position.rowId, row + 1)) if (groupKeys[row] === position.groupKey) return row
  return first
}

/** Whether both positions are the same cell of the layout. */
export function sameCell(layout: GridLayout, a: GridPosition | null, b: GridPosition | null): boolean {
  return a !== null && b !== null && a.rowId === b.rowId && a.columnId === b.columnId && rowIndexOf(layout, a) === rowIndexOf(layout, b)
}

/** Where the active cell is in the layout, or null when there is none or it has left the table. */
export function indexOfActive(state: GridState, layout: GridLayout): { row: number; column: number } | null {
  if (!state.active) return null
  const row = rowIndexOf(layout, state.active)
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
      // The cell below is next, so a column can be filled in from the keyboard.
      const next = input.shift ? position.row : clamp(position.row + 1, layout.rowIds.length - 1)
      return resultOf(at(layout, next, position.column), true, [{ kind: "commit" }])
    }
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
    // A range collapses to its active cell first.
    if (position && rangeOf(state, layout) && isMultiCell(rangeOf(state, layout))) return resultOf(collapsed(state))
    // With nothing to clear the key is not the grid's, so it reaches whatever sits behind it.
    return state.active ? resultOf(IDLE) : resultOf(state, false)
  }
  if (input.other) return resultOf(state, false)
  if (key === " " && input.shift && !input.primary && position) return resultOf(state, true, [{ kind: "tick", rowId: layout.rowIds[position.row] }])

  const move = MOVES[key]
  if (position && key.toLowerCase() === "a" && input.primary && !input.shift) return resultOf({ active: state.active, all: true, editing: false })
  if (move && position && (input.shift || input.primary)) {
    // Shift extends by one cell, Ctrl jumps to the edge, both together extend to the edge.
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
    // Past either end the key is released, so Tab can leave the grid.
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

/** The scroll offset that brings a span fully into view, or the current one when it already is. */
export function scrollToReveal(start: number, size: number, scroll: number, viewport: number, inset = 0): number {
  if (start < scroll + inset) return Math.max(0, start - inset)
  if (start + size > scroll + viewport) return start + size - viewport
  return scroll
}
