/**
 * The shape of a batch write to a database, its wire form and the limits a write is held to before it
 * is sent. A forward write (paste, fill, clear, bulk edit) is never split, so it is refused when it is
 * over a limit; an undo or redo is sent guarded and in chunks. No React and no HTTP in here.
 */

import type { BatchWriteDto, DatabaseBatchDto } from "@/api/types"

import { encodeCell, isEmptyCell, type CellValue } from "./model/cell"
import type { DatabaseRow, WritableCell } from "./api"

/** The most JSON bytes of a forward write. The host reads 24 MB, and the undo of a write is about twice its size. */
export const FORWARD_BODY_LIMIT_BYTES = 8 * 1024 * 1024
/** The most JSON bytes of one undo or redo call. */
export const UNDO_CHUNK_BYTES = 8 * 1024 * 1024
/** The most rows of one undo or redo call. */
export const UNDO_CHUNK_ROWS = 5000
export const MAX_BATCH_ROWS = 5000
export const MAX_NEW_ROWS = 1000
export const MAX_BATCH_CELLS = 100_000
export const MAX_TEXT_CELL = 10_000
export const MAX_NEW_OPTIONS = 1000
export const MAX_OPTION_NAME = 200

/** A select, status or multi cell that names its options instead of, or after, its ids. The host resolves each name by option name and mints the ones a select or multi property lacks. */
export interface NamedOptions {
  readonly kind: "named"
  /** A select or status cell with an empty id, or a multi cell holding the ids that are already known. */
  readonly cell: WritableCell
  readonly names: readonly string[]
}

export type BatchCell = WritableCell | NamedOptions

export interface BatchWrite {
  readonly noteId: string
  readonly set?: Readonly<Record<string, BatchCell>>
  readonly clear?: readonly string[]
  readonly title?: string
  /** The stored cells the write believes it replaces, null for none. Undo and redo always give it. */
  readonly expect?: Readonly<Record<string, CellValue | null>>
  readonly expectTitle?: string
}

export interface BatchNewRow {
  readonly title?: string
  readonly set?: Readonly<Record<string, BatchCell>>
  /** Properties the new row starts without, so the host does not give them a default. */
  readonly clear?: readonly string[]
}

export interface BatchRequest {
  readonly writes: readonly BatchWrite[]
  /** With `viewId`, `afterRowId` is a place in that view, and the rows go to the end of the others. */
  readonly newRows?: { readonly afterRowId?: string; readonly viewId?: string; readonly rows: readonly BatchNewRow[] }
  readonly newOptions?: Readonly<Record<string, readonly { name: string; color?: string }[]>>
  readonly guarded?: boolean
}

export type BatchLimit = "bytes" | "rows" | "newRows" | "cells" | "undoRow" | "textCell" | "options" | "optionName"

/** A write that is over a limit. Nothing was sent. */
export class BatchLimitError extends Error {
  readonly limit: BatchLimit
  constructor(limit: BatchLimit) {
    super(`The write is over the ${limit} limit.`)
    this.name = "BatchLimitError"
    this.limit = limit
  }
}

/**
 * A cell as the host compares it: null for no cell or an empty one, and nothing a newer build kept
 * beside the tag and the value. Recorded `before` and `after` cells go through this.
 */
export function normalizeCell(cell: CellValue | null | undefined): CellValue | null {
  if (!cell) return null
  if (cell.kind === "raw") return cell
  return isEmptyCell(cell) ? null : withoutExtra(cell)
}

function cellToWire(cell: BatchCell): unknown {
  if ("kind" in cell && cell.kind === "named") {
    const wire = encodeCell(withoutExtra(cell.cell)) as Record<string, unknown>
    return cell.cell.kind === "multi" ? { ...wire, optionNames: [...cell.names] } : { ...wire, optionName: cell.names[0] }
  }
  return encodeCell(withoutExtra(cell as CellValue))
}

function withoutExtra(cell: CellValue): CellValue {
  if (cell.kind === "raw" || cell.extra === undefined) return cell
  const { extra: _extra, ...rest } = cell
  return rest as CellValue
}

function setToWire(set: Readonly<Record<string, BatchCell>> | undefined): Record<string, unknown> | undefined {
  if (set === undefined) return undefined
  const wire: Record<string, unknown> = {}
  for (const [propertyId, cell] of Object.entries(set)) {
    const bare = "kind" in cell && cell.kind === "named" ? cell.cell : (cell as CellValue)
    if (bare.kind === "raw" || bare.kind === "ref") throw new Error(`The cell for property ${propertyId} is read only.`)
    wire[propertyId] = cellToWire(cell)
  }
  return wire
}

function writeToWire(write: BatchWrite): BatchWriteDto {
  const dto: BatchWriteDto = { noteId: write.noteId }
  if (write.set) dto.set = setToWire(write.set)
  if (write.clear && write.clear.length > 0) dto.clear = [...write.clear]
  if (write.title !== undefined) dto.title = write.title
  if (write.expect !== undefined || write.expectTitle !== undefined) {
    const expect: Record<string, unknown> = {}
    for (const [propertyId, cell] of Object.entries(write.expect ?? {})) expect[propertyId] = cell === null ? null : encodeCell(withoutExtra(cell))
    if (write.expectTitle !== undefined) expect.title = write.expectTitle
    dto.expect = expect
  }
  return dto
}

/** The request body for the batch route. */
export function batchToWire(request: BatchRequest): DatabaseBatchDto {
  const dto: DatabaseBatchDto = { writes: request.writes.map(writeToWire) }
  if (request.newRows) {
    dto.newRows = {
      afterRowId: request.newRows.afterRowId ?? null,
      ...(request.newRows.viewId === undefined ? {} : { viewId: request.newRows.viewId }),
      rows: request.newRows.rows.map((row) => ({
        ...(row.title !== undefined ? { title: row.title } : {}),
        ...(row.set ? { set: setToWire(row.set) } : {}),
        ...(row.clear && row.clear.length > 0 ? { clear: [...row.clear] } : {}),
      })),
    }
  }
  if (request.newOptions) {
    dto.newOptions = Object.fromEntries(
      Object.entries(request.newOptions).map(([propertyId, options]) => [propertyId, options.map((o) => ({ name: o.name, color: o.color ?? null }))]),
    )
  }
  if (request.guarded) dto.guarded = true
  return dto
}

const encoder = new TextEncoder()

/** The UTF-8 size of a request body. */
export function bodyBytes(json: string): number {
  return encoder.encode(json).byteLength
}

/** How many cells a request writes, counting each set and each cleared property. */
export function countCells(request: BatchRequest): number {
  let cells = 0
  for (const write of request.writes) cells += Object.keys(write.set ?? {}).length + (write.clear?.length ?? 0)
  for (const row of request.newRows?.rows ?? []) cells += Object.keys(row.set ?? {}).length
  return cells
}

/**
 * Refuses a forward write that is over a limit, before anything is sent. The body size is measured on the
 * serialised request, so what is checked is what would be sent.
 */
export function assertForwardWithinLimits(request: BatchRequest, json: string): void {
  if (request.writes.length + (request.newRows?.rows.length ?? 0) > MAX_BATCH_ROWS) throw new BatchLimitError("rows")
  if ((request.newRows?.rows.length ?? 0) > MAX_NEW_ROWS) throw new BatchLimitError("newRows")
  if (countCells(request) > MAX_BATCH_CELLS) throw new BatchLimitError("cells")
  assertCellLimits(request)
  if (bodyBytes(json) > FORWARD_BODY_LIMIT_BYTES) throw new BatchLimitError("bytes")
}

/** The host's per cell limits: text length, option name length and how many options a write names. */
function assertCellLimits(request: BatchRequest): void {
  const check = (set: Readonly<Record<string, BatchCell>> | undefined) => {
    for (const cell of Object.values(set ?? {})) {
      if ("kind" in cell && cell.kind === "named") {
        if (cell.names.some((name) => name.length > MAX_OPTION_NAME)) throw new BatchLimitError("optionName")
      } else if (cell.kind === "text" && cell.value.length > MAX_TEXT_CELL) {
        throw new BatchLimitError("textCell")
      }
    }
  }
  for (const write of request.writes) check(write.set)
  for (const row of request.newRows?.rows ?? []) check(row.set)
  let added = 0
  for (const options of Object.values(request.newOptions ?? {})) {
    if (options.some((option) => option.name.length > MAX_OPTION_NAME)) throw new BatchLimitError("optionName")
    added += options.length
  }
  if (added > MAX_NEW_OPTIONS) throw new BatchLimitError("options")
}

// ---- Undo size -------------------------------------------------------------------------------------

/** A cheap upper bound of the JSON a cell takes: text can grow sixfold when escaped. */
function cellWeight(cell: CellValue | null | undefined): number {
  if (cell === null || cell === undefined) return 8
  switch (cell.kind) {
    case "text":
      return cell.value.length * 6 + 40
    case "multi":
      return cell.optionIds.reduce((total, id) => total + id.length + 4, 40)
    case "ref":
      return cell.noteIds.reduce((total, id) => total + id.length + 4, 40)
    case "raw":
      return JSON.stringify(cell.json).length
    default:
      return 120
  }
}

/**
 * Refuses a forward write when the undo of any single row of it could not fit one undo call. The undo
 * form of a row carries the cells it replaced as `set` and the cells it wrote as `expect`, so it is built
 * from the cached rows. A row is measured exactly only when a cheap bound says it may be too large.
 */
export function assertUndoRowsFit(request: BatchRequest, cached: ReadonlyMap<string, DatabaseRow>): void {
  for (const write of request.writes) {
    const row = cached.get(write.noteId)
    const properties = [...Object.keys(write.set ?? {}), ...(write.clear ?? [])]
    let bound = 80 + (row?.title.length ?? 0) * 6 + (write.title?.length ?? 0) * 6
    for (const propertyId of properties) {
      const after = write.set?.[propertyId]
      const afterCell = after === undefined ? null : "kind" in after && after.kind === "named" ? after.cell : (after as CellValue)
      bound += 2 * (cellWeight(row?.values[propertyId]) + cellWeight(afterCell))
    }
    if (bound <= UNDO_CHUNK_BYTES) continue

    const undoWrite = {
      noteId: write.noteId,
      set: Object.fromEntries(properties.flatMap((propertyId) => (row?.values[propertyId] ? [[propertyId, encodeCell(row.values[propertyId])]] : []))),
      expect: Object.fromEntries(properties.map((propertyId) => [propertyId, write.set?.[propertyId] ? cellToWire(write.set[propertyId]) : null])),
      title: row?.title,
      ...(write.title !== undefined ? { expectTitle: write.title } : {}),
    }
    if (bodyBytes(JSON.stringify(undoWrite, (_key, value) => (value === undefined ? null : value))) > UNDO_CHUNK_BYTES) {
      throw new BatchLimitError("undoRow")
    }
  }
}
