import type { WidgetSizeDto } from "@/api/types"
import { clamp } from "./clamp"

// Aliases the wire type so placement and the saved board cannot drift apart.
export type WidgetSize = WidgetSizeDto

// Transient output that is never persisted.
export interface WidgetPlacement {
  column: number
  row: number
  columnSpan: number
  rowSpan: number
}

// A -1 on either axis means unassigned and the widget takes the first free cell.
export interface DesiredPlacement {
  column: number
  row: number
  size: WidgetSize
}

interface Cell {
  column: number
  row: number
}

const INVALID_COLUMN_COUNT = "Column count must be at least 1."

// Dense pack in input order so a later narrow widget can fill a hole.
export function pack(sizes: readonly WidgetSize[], columnCount: number): WidgetPlacement[] {
  if (columnCount < 1) throw new RangeError(INVALID_COLUMN_COUNT)

  const occupied: boolean[][] = []
  const placements: WidgetPlacement[] = []

  for (const size of sizes) {
    // Rows are only floored because the grid is unbounded downward.
    const columns = clamp(size.columns, 1, columnCount)
    const rows = Math.max(1, size.rows)

    const { column, row } = findFirstFit(occupied, columns, rows, columnCount)
    occupy(occupied, column, row, columns, rows, columnCount)
    placements.push({ column, row, columnSpan: columns, rowSpan: rows })
  }

  return placements
}

export function resolve(
  desired: readonly DesiredPlacement[],
  columnCount: number,
  anchorIndex = -1,
): WidgetPlacement[] {
  if (columnCount < 1) throw new RangeError(INVALID_COLUMN_COUNT)

  // resolveOrder visits every index once. Every slot is written before the return.
  const placements = new Array<WidgetPlacement>(desired.length)
  const occupied: boolean[][] = []

  for (const i of resolveOrder(desired, anchorIndex)) {
    const d = desired[i]
    const columns = clamp(d.size.columns, 1, columnCount)
    const rows = Math.max(1, d.size.rows)

    let column: number
    let row: number
    if (d.column < 0 || d.row < 0) {
      ;({ column, row } = findFirstFit(occupied, columns, rows, columnCount))
    } else {
      // Clamp the span first because the rightmost legal column depends on it.
      column = clamp(d.column, 0, columnCount - columns)
      // Push down only. An intentional gap above must survive.
      row = Math.max(0, d.row)
      while (!fits(occupied, column, row, columns, rows)) row++
    }

    occupy(occupied, column, row, columns, rows, columnCount)
    placements[i] = { column, row, columnSpan: columns, rowSpan: rows }
  }

  return placements
}

// The anchor keeps its cell while the rest settle. It then rises as far as room allows. A dropped tile can swap.
export function compact(
  placements: readonly WidgetPlacement[],
  columnCount: number,
  anchorIndex = -1,
): WidgetPlacement[] {
  if (columnCount < 1) throw new RangeError(INVALID_COLUMN_COUNT)

  const hasAnchor = anchorIndex >= 0 && anchorIndex < placements.length
  const order = placements
    .map((_, i) => i)
    .filter((i) => i !== anchorIndex)
    .sort((a, b) => placements[a].row - placements[b].row || placements[a].column - placements[b].column || a - b)

  const settle = (anchorRow: number): { result: WidgetPlacement[]; occupied: boolean[][] } => {
    const result = new Array<WidgetPlacement>(placements.length)
    const occupied: boolean[][] = []
    if (hasAnchor) {
      const a = placements[anchorIndex]
      occupy(occupied, a.column, anchorRow, a.columnSpan, a.rowSpan, columnCount)
      result[anchorIndex] = { ...a, row: anchorRow }
    }
    for (const i of order) {
      const p = placements[i]
      let row = 0
      while (!fits(occupied, p.column, row, p.columnSpan, p.rowSpan)) row++
      occupy(occupied, p.column, row, p.columnSpan, p.rowSpan, columnCount)
      result[i] = { ...p, row }
    }
    return { result, occupied }
  }

  if (!hasAnchor) return settle(0).result

  const anchor = placements[anchorIndex]
  let anchorRow = anchor.row
  for (;;) {
    const { result } = settle(anchorRow)
    const rest: boolean[][] = []
    result.forEach((p, i) => {
      if (i !== anchorIndex) occupy(rest, p.column, p.row, p.columnSpan, p.rowSpan, columnCount)
    })
    let row = 0
    while (row < anchorRow && !fits(rest, anchor.column, row, anchor.columnSpan, anchor.rowSpan)) row++
    if (row === anchorRow) return result
    anchorRow = row
  }
}

export function resolveOrder(desired: readonly DesiredPlacement[], anchorIndex: number): number[] {
  // Unassigned axes sort last. Infinity is safe because equal keys are checked before subtracting.
  const rowKey = (i: number): number => (desired[i].row < 0 ? Infinity : desired[i].row)
  const columnKey = (i: number): number => (desired[i].column < 0 ? Infinity : desired[i].column)

  const rest = desired
    .map((_, i) => i)
    .filter((i) => i !== anchorIndex)
    .sort((a, b) => {
      const ra = rowKey(a)
      const rb = rowKey(b)
      if (ra !== rb) return ra - rb
      const ca = columnKey(a)
      const cb = columnKey(b)
      if (ca !== cb) return ca - cb
      return a - b
    })

  return anchorIndex >= 0 && anchorIndex < desired.length ? [anchorIndex, ...rest] : rest
}

// Scanning one row past the extent always finds a fit.
function findFirstFit(
  occupied: readonly boolean[][],
  columns: number,
  rows: number,
  columnCount: number,
): Cell {
  for (let row = 0; row <= occupied.length; row++) {
    for (let column = 0; column <= columnCount - columns; column++) {
      if (fits(occupied, column, row, columns, rows)) return { column, row }
    }
  }

  return { column: 0, row: occupied.length }
}

function fits(
  occupied: readonly boolean[][],
  column: number,
  row: number,
  columns: number,
  rows: number,
): boolean {
  for (let r = row; r < row + rows; r++) {
    // Rows past the extent are empty. The push down loop in resolve relies on this.
    if (r >= occupied.length) return true

    for (let c = column; c < column + columns; c++) {
      if (occupied[r][c]) return false
    }
  }

  return true
}

function occupy(
  occupied: boolean[][],
  column: number,
  row: number,
  columns: number,
  rows: number,
  columnCount: number,
): void {
  while (occupied.length < row + rows) occupied.push(new Array<boolean>(columnCount).fill(false))

  for (let r = row; r < row + rows; r++) {
    for (let c = column; c < column + columns; c++) occupied[r][c] = true
  }
}
