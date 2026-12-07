/**
 * The batch writes a paste, a clear and a fill make from a block of values and a range. Pure: layout, rows
 * and properties are inputs, so every rule is testable without a grid.
 */

import type { DatabaseRow } from "../api"
import { type BatchCell, type BatchNewRow, type BatchWrite, MAX_NEW_ROWS } from "../batch"
import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { type CheckWords, type CopiedBlock, copiedCell, isWritableType, parseForProperty, storedCell, type Parsed } from "./clipboard"
import type { GridRange } from "./grid-keys"

export interface PlanInput {
  readonly databaseId: string
  readonly checkWords: CheckWords
  readonly rowIds: readonly string[]
  readonly columnIds: readonly string[]
  readonly rowOf: (rowId: string) => DatabaseRow | undefined
  readonly propertyOf: (columnId: string) => Property | undefined
  readonly locale: string
  /** What a row added after the last shown one starts with, so it stays in the view and group it was pasted into. */
  readonly newRow?: { readonly cells: Readonly<Record<string, BatchCell>>; readonly clear: readonly string[] }
}

export interface PlanCounts {
  /** Ticked rows left out because their group is collapsed. */
  collapsed?: number
  /** Cells the plan writes or clears, new rows' cells included. */
  written: number
  /** Cells whose text is not a value of their column's type. */
  misfit: number
  readOnly: number
  /** Columns of the block that fell past the last visible column. */
  columnsDropped: number
  /** Rows the block needs past the cap, so nothing is written. */
  tooManyRows: boolean
}

export interface Plan {
  readonly writes: BatchWrite[]
  readonly newRows: BatchNewRow[]
  /** The row new rows go after: the last shown row. */
  readonly afterRowId: string | undefined
  readonly counts: PlanCounts
  /** The size of the block a paste covers, from the top left of the range. */
  readonly extent?: { readonly rows: number; readonly columns: number }
}

interface Collected {
  set: Record<string, NonNullable<BatchWrite["set"]>[string]>
  clear: string[]
  title?: string
}

export function emptyCounts(): PlanCounts {
  return { written: 0, misfit: 0, readOnly: 0, columnsDropped: 0, tooManyRows: false }
}

/** The writes collected per row, without the rows nothing was collected for. */
function writesOf(collected: ReadonlyMap<string, Collected>): BatchWrite[] {
  const writes: BatchWrite[] = []
  for (const [noteId, { set, clear, title }] of collected) {
    const sets = Object.keys(set).length > 0
    if (!sets && clear.length === 0 && title === undefined) continue
    writes.push({ noteId, ...(sets ? { set } : {}), ...(clear.length > 0 ? { clear } : {}), ...(title !== undefined ? { title } : {}) })
  }
  return writes
}

/** Where a block of `height` by `width` values lands in a range: one value fills it, an exact multiple tiles, anything else goes in once at the top left. */
function tiles(range: GridRange, height: number, width: number): { rows: number; columns: number } {
  const rangeHeight = range.rowTo - range.rowFrom + 1
  const rangeWidth = range.columnTo - range.columnFrom + 1
  if (height === 1 && width === 1) return { rows: rangeHeight, columns: rangeWidth }
  if (rangeHeight % height === 0 && rangeWidth % width === 0 && (rangeHeight > height || rangeWidth > width)) return { rows: rangeHeight, columns: rangeWidth }
  return { rows: height, columns: width }
}

/**
 * Collects the writes of a block of text pasted with its top left at the range's top left. `copied` is the
 * same block with its stored cells, when the app made it.
 */
export function planPaste(values: readonly (readonly string[])[], range: GridRange, input: PlanInput, copied?: CopiedBlock): Plan {
  const counts = emptyCounts()
  const height = values.length
  const width = values[0]?.length ?? 0
  if (height === 0 || width === 0) return { writes: [], newRows: [], afterRowId: undefined, counts }
  const extent = tiles(range, height, width)
  const lastColumn = input.columnIds.length - 1
  counts.columnsDropped = Math.max(0, range.columnFrom + extent.columns - 1 - lastColumn)
  const columns = Math.min(extent.columns, lastColumn - range.columnFrom + 1)
  const existing = Math.max(0, Math.min(extent.rows, input.rowIds.length - range.rowFrom))
  const extra = extent.rows - existing
  if (extra > MAX_NEW_ROWS) {
    counts.tooManyRows = true
    return { writes: [], newRows: [], afterRowId: undefined, counts }
  }
  const collected = new Map<string, Collected>()
  const fresh: Collected[] = Array.from({ length: extra }, () => ({ set: {}, clear: [] }))
  const unreadable = new Set<string>()
  for (let r = 0; r < extent.rows; r++) {
    const rowIndex = range.rowFrom + r
    const isNew = rowIndex >= input.rowIds.length
    const rowId = isNew ? undefined : input.rowIds[rowIndex]
    const target = isNew ? fresh[rowIndex - input.rowIds.length] : (collected.get(rowId!) ?? collected.set(rowId!, { set: {}, clear: [] }).get(rowId!)!)
    for (let c = 0; c < columns; c++) {
      const columnId = input.columnIds[range.columnFrom + c]
      const property = input.propertyOf(columnId)
      if (!property) continue
      const stored = copied ? storedCell(copied, r % height, c % width, property, input.databaseId) : undefined
      const parsed: Parsed = stored === undefined ? parseForProperty(property, values[r % height][c % width], input.locale) : { kind: "cell", cell: stored }
      if (parsed.kind === "readonly") {
        counts.readOnly++
        continue
      }
      if (parsed.kind === "misfit") {
        counts.misfit++
        continue
      }
      // A cell this build cannot write is left as it is.
      const existing = rowId === undefined ? null : input.rowOf(rowId)
      const held = existing ? read(existing, property) : null
      if (held && (held.kind === "raw" || held.kind === "ref")) {
        if (!unreadable.has(`${rowId}\n${columnId}`)) counts.readOnly++
        unreadable.add(`${rowId}\n${columnId}`)
        continue
      }
      counts.written++
      if (parsed.kind === "title") target.title = parsed.text
      else if (parsed.cell === null) target.clear.push(columnId)
      else target.set[columnId] = parsed.cell
    }
  }
  // A new row that holds nothing, because every value for it was left out, is not made.
  const newRows: BatchNewRow[] = fresh.filter((one) => one.title !== undefined || Object.keys(one.set).length > 0).map((one) => {
    // A pasted value wins over what the view gives a new row.
    const set = { ...input.newRow?.cells, ...one.set }
    const clear = (input.newRow?.clear ?? []).filter((id) => !(id in set))
    return { ...(one.title !== undefined ? { title: one.title } : {}), ...(Object.keys(set).length > 0 ? { set } : {}), ...(clear.length > 0 ? { clear } : {}) }
  })
  return { writes: writesOf(collected), newRows, afterRowId: input.rowIds.at(-1), counts, extent: { rows: extent.rows, columns } }
}

/** Clears every writable cell of a range. A title is cleared only when the range is the title column alone. */
export function planClear(range: GridRange, input: PlanInput, titleColumnId: string | null): Plan {
  const counts = emptyCounts()
  const writes: BatchWrite[] = []
  const onlyTitle = range.columnFrom === range.columnTo && input.columnIds[range.columnFrom] === titleColumnId
  // A row in several groups is in the range more than once, and the host takes one write per row.
  for (const rowId of new Set(input.rowIds.slice(range.rowFrom, range.rowTo + 1))) {
    const row = input.rowOf(rowId)
    if (!row) continue
    const clear: string[] = []
    let title: string | undefined
    for (let c = range.columnFrom; c <= range.columnTo; c++) {
      const columnId = input.columnIds[c]
      const property = input.propertyOf(columnId)
      if (!property || !isWritableType(property)) {
        counts.readOnly++
        continue
      }
      if (property.type === "title") {
        if (onlyTitle && row.title !== "") {
          title = ""
          counts.written++
        }
        continue
      }
      const held = read(row, property)
      if (held === null) continue
      if (held.kind === "raw" || held.kind === "ref") {
        counts.readOnly++
        continue
      }
      clear.push(columnId)
      counts.written++
    }
    if (clear.length > 0 || title !== undefined) writes.push({ noteId: rowId, ...(clear.length > 0 ? { clear } : {}), ...(title !== undefined ? { title } : {}) })
  }
  return { writes, newRows: [], afterRowId: undefined, counts }
}

/** Fill down: each column's top cell goes into the rows below it in the range, or, for a range of one row, each cell takes the one above. */
export function planFill(range: GridRange, input: PlanInput): Plan {
  const counts = emptyCounts()
  const oneRow = range.rowFrom === range.rowTo
  if (oneRow && range.rowFrom === 0) return { writes: [], newRows: [], afterRowId: undefined, counts }
  const sourceIndex = oneRow ? range.rowFrom - 1 : range.rowFrom
  const targets = oneRow ? [range.rowFrom] : Array.from({ length: range.rowTo - range.rowFrom }, (_, i) => range.rowFrom + 1 + i)
  const source = input.rowOf(input.rowIds[sourceIndex])
  if (!source) return { writes: [], newRows: [], afterRowId: undefined, counts }
  const writes = new Map<string, Collected>()
  for (let c = range.columnFrom; c <= range.columnTo; c++) {
    const columnId = input.columnIds[c]
    const property = input.propertyOf(columnId)
    if (!property || !isWritableType(property)) {
      counts.readOnly += targets.length
      continue
    }
    if (property.type === "title") {
      for (const index of targets) {
        const rowId = input.rowIds[index]
        const one = writes.get(rowId) ?? { set: {}, clear: [] }
        one.title = source.title
        writes.set(rowId, one)
        counts.written++
      }
      continue
    }
    const held = read(source, property)
    if (held && (held.kind === "raw" || held.kind === "ref")) {
      counts.readOnly += targets.length
      continue
    }
    for (const index of targets) {
      const rowId = input.rowIds[index]
      const one = writes.get(rowId) ?? { set: {}, clear: [] }
      if (held === null) one.clear.push(columnId)
      else one.set[columnId] = held
      writes.set(rowId, one)
      counts.written++
    }
  }
  return { writes: writesOf(writes), newRows: [], afterRowId: undefined, counts }
}

/** A range as a copy writes it. */
export function rangeCopy(range: GridRange, input: PlanInput): CopiedBlock {
  const properties = input.columnIds.slice(range.columnFrom, range.columnTo + 1).map((id) => input.propertyOf(id))
  const rows = input.rowIds.slice(range.rowFrom, range.rowTo + 1).map((rowId) => {
    const row = input.rowOf(rowId)
    return properties.map((property) => (row && property ? copiedCell(row, property, input.locale, input.checkWords) : { text: "" }))
  })
  return { databaseId: input.databaseId, columns: properties.map((property) => ({ propertyId: property?.id ?? "", type: property?.type ?? "" })), rows }
}
