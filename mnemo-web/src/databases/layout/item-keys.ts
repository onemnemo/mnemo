/**
 * Keyboard handling for board cards and list rows. A list is one column. The view runs the returned
 * effects. Arrows stop at the edges and never move focus into the note.
 */

export interface ItemState {
  readonly active: string | null
}

export interface ItemLayout {
  /** The items of each column in the order shown. A list has one column. */
  readonly columns: readonly (readonly string[])[]
  /** Vertical offset in the column. Left and Right pick the closest one. */
  readonly topOf: (rowId: string) => number
  readonly editable: boolean
  /** Some rows are selected. */
  readonly ticked: boolean
}

export interface ItemKeyInput {
  readonly key: string
  readonly shift: boolean
  /** Ctrl, or Cmd on a Mac. */
  readonly primary: boolean
  /** Alt, or Ctrl on a Mac. */
  readonly other: boolean
}

export type ItemEffect =
  | { readonly kind: "open"; readonly rowId: string }
  | { readonly kind: "rename"; readonly rowId: string }
  | { readonly kind: "tick"; readonly rowId: string }
  /** Selects every item from one to the other, including both, like Shift+click. */
  | { readonly kind: "tick-range"; readonly from: string; readonly to: string }
  | { readonly kind: "tick-all" }
  | { readonly kind: "clear-ticks" }
  /** `item` is null when rows are selected. The view then trashes the selected rows. */
  | { readonly kind: "trash"; readonly rowId: string | null }
  | { readonly kind: "duplicate"; readonly rowId: string }

export interface ItemKeyResult {
  readonly state: ItemState
  readonly effects: readonly ItemEffect[]
  readonly handled: boolean
}

const IDLE: ItemState = { active: null }

function find(layout: ItemLayout, rowId: string | null): { column: number; index: number } | null {
  if (rowId === null) return null
  for (let column = 0; column < layout.columns.length; column++) {
    const index = layout.columns[column].indexOf(rowId)
    if (index >= 0) return { column, index }
  }
  return null
}

function firstItem(layout: ItemLayout): string | null {
  for (const column of layout.columns) if (column.length > 0) return column[0]
  return null
}

function lastItem(layout: ItemLayout): string | null {
  for (let column = layout.columns.length - 1; column >= 0; column--) {
    const items = layout.columns[column]
    if (items.length > 0) return items[items.length - 1]
  }
  return null
}

function beside(layout: ItemLayout, from: number, step: 1 | -1, top: number): string | null {
  for (let column = from + step; column >= 0 && column < layout.columns.length; column += step) {
    const items = layout.columns[column]
    if (items.length === 0) continue
    let best = items[0]
    let distance = Math.abs(layout.topOf(best) - top)
    for (const id of items) {
      const gap = Math.abs(layout.topOf(id) - top)
      if (gap < distance) {
        best = id
        distance = gap
      }
    }
    return best
  }
  return null
}

const done = (state: ItemState, effects: ItemEffect[] = []): ItemKeyResult => ({ state, effects, handled: true })
const pass = (state: ItemState): ItemKeyResult => ({ state, effects: [], handled: false })

export function reduceItemKey(state: ItemState, input: ItemKeyInput, layout: ItemLayout): ItemKeyResult {
  const at = find(layout, state.active)
  // The active item may no longer be in the view.
  const current: ItemState = at ? state : IDLE
  const { key, shift, primary, other } = input
  if (other) return pass(current)
  const arrow = key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight"

  if (key === "Escape" && !primary && !shift) {
    if (layout.ticked) return done(current, [{ kind: "clear-ticks" }])
    return current.active === null ? pass(current) : done(IDLE)
  }
  if (primary && !shift && key.toLowerCase() === "a") return firstItem(layout) === null ? pass(current) : done(current, [{ kind: "tick-all" }])

  if (!at) {
    if (!primary && (arrow || key === "Home" || key === "End")) {
      const first = key === "End" ? lastItem(layout) : firstItem(layout)
      return first === null ? pass(current) : done({ active: first })
    }
    return pass(current)
  }

  const rowId = at.column >= 0 ? layout.columns[at.column][at.index] : null
  if (rowId === null) return pass(current)
  const column = layout.columns[at.column]

  if (key === "Enter" && !shift) return done(current, [{ kind: "open", rowId }])
  if (key === "F2" && !primary && !shift) return layout.editable ? done(current, [{ kind: "rename", rowId }]) : pass(current)
  if (key === " " && !primary && !shift) return layout.editable ? done(current, [{ kind: "tick", rowId }]) : pass(current)
  if ((key === "Delete" || key === "Backspace") && !primary && !shift) {
    return layout.editable ? done(current, [{ kind: "trash", rowId: layout.ticked ? null : rowId }]) : pass(current)
  }
  // The view handles duplicate itself when rows are selected.
  if (primary && !shift && key.toLowerCase() === "d") return layout.editable && !layout.ticked ? done(current, [{ kind: "duplicate", rowId }]) : pass(current)

  if (key === "Home" || key === "End") {
    if (shift) return pass(current)
    if (primary) {
      const target = key === "Home" ? firstItem(layout) : lastItem(layout)
      return done({ active: target ?? rowId })
    }
    return done({ active: key === "Home" ? column[0] : column[column.length - 1] })
  }

  if (key === "ArrowUp" || key === "ArrowDown") {
    if (primary) return pass(current)
    const next = column[at.index + (key === "ArrowUp" ? -1 : 1)]
    // Still handled at an edge so the note does not react.
    if (next === undefined) return done(current)
    if (shift) return layout.editable ? done({ active: next }, [{ kind: "tick-range", from: rowId, to: next }]) : done({ active: next })
    return done({ active: next })
  }

  if (key === "ArrowLeft" || key === "ArrowRight") {
    if (primary || shift) return pass(current)
    const next = beside(layout, at.column, key === "ArrowLeft" ? -1 : 1, layout.topOf(rowId))
    return done(next === null ? current : { active: next })
  }

  return pass(current)
}
