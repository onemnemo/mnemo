/** All writes to the cached rows go through here. A late response never replaces a newer row. */

import type { QueryClient } from "@tanstack/react-query"

import type { DatabaseRow } from "./api"

const HOST_UTC_STAMP = /(Z|\+00:00)$/

/** Host stamps are UTC with seven fraction digits and can be compared as text. `Date.parse` drops digits below a millisecond. */
export function isLaterStamp(a: string, b: string): boolean {
  if (a.length === b.length && HOST_UTC_STAMP.test(a) && HOST_UTC_STAMP.test(b)) return a > b
  return Date.parse(a) > Date.parse(b)
}

/** Same as the host's `ORDER BY SortKey, NoteId`, by UTF-16 code unit. This is the order in a view where no row has been moved. */
export function compareRows(a: DatabaseRow, b: DatabaseRow): number {
  if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1
  if (a.noteId !== b.noteId) return a.noteId < b.noteId ? -1 : 1
  return 0
}

/** Returns the row with the later `updatedAt`. A tie returns the incoming one. A move does not change `updatedAt`. See {@link writeRowToCaches} for how positions are merged. */
export function mergeRow(existing: DatabaseRow | undefined, incoming: DatabaseRow): DatabaseRow {
  if (existing === undefined) return incoming
  return isLaterStamp(existing.updatedAt, incoming.updatedAt) ? existing : incoming
}

/** For a move response the position in that view comes from the incoming row. */
function mergeAnswer(existing: DatabaseRow | undefined, incoming: DatabaseRow, takeSortKey: boolean): DatabaseRow {
  const kept = mergeRow(existing, incoming)
  return takeSortKey && kept.sortKey !== incoming.sortKey ? { ...kept, sortKey: incoming.sortKey } : kept
}

function insertSorted(rows: DatabaseRow[], row: DatabaseRow): void {
  let low = 0
  let high = rows.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (compareRows(rows[mid], row) < 0) low = mid + 1
    else high = mid
  }
  rows.splice(low, 0, row)
}

/** A held row is left out of the result. */
export function mergeRowIntoList(
  list: readonly DatabaseRow[],
  incoming: DatabaseRow,
  takeSortKey = false,
): DatabaseRow[] {
  const at = list.findIndex((row) => row.noteId === incoming.noteId)
  const existing = at === -1 ? undefined : list[at]
  const kept = mergeAnswer(existing, incoming, takeSortKey)
  const next = at === -1 ? list.slice() : [...list.slice(0, at), ...list.slice(at + 1)]
  if (!kept.held) insertSorted(next, kept)
  return next
}

function differs(local: DatabaseRow, fetched: DatabaseRow): boolean {
  return isLaterStamp(local.updatedAt, fetched.updatedAt) || isLaterStamp(fetched.updatedAt, local.updatedAt) || local.sortKey !== fetched.sortKey
}

const NO_WRITES: ReadonlyMap<string, DatabaseRow> = new Map()

/**
 * Merges a fetched list with the cached one. `written` has the rows written locally after the fetch began.
 * Their local copy is kept unless the fetched one is newer. `kept` means the result may not match the host.
 */
export function mergeFetchedRows(
  cached: readonly DatabaseRow[] | undefined,
  fetched: readonly DatabaseRow[],
  written: ReadonlyMap<string, DatabaseRow> = NO_WRITES,
): { rows: DatabaseRow[]; kept: boolean } {
  const byId = new Map<string, DatabaseRow>()
  for (const row of cached ?? []) byId.set(row.noteId, row)

  let kept = false
  const merged: DatabaseRow[] = []
  const seen = new Set<string>()
  for (const row of fetched) {
    seen.add(row.noteId)
    const cachedCopy = byId.get(row.noteId)
    const writtenCopy = written.get(row.noteId)
    let chosen: DatabaseRow
    if (writtenCopy === undefined) {
      chosen = mergeRow(cachedCopy, row)
    } else {
      const local = cachedCopy ?? writtenCopy
      if (isLaterStamp(row.updatedAt, local.updatedAt)) {
        chosen = row
        // A move does not change `updatedAt`, so a local move may be lost with the local copy.
        if (row.sortKey !== local.sortKey) kept = true
      } else {
        chosen = local
        if (differs(local, row)) kept = true
      }
    }
    if (!chosen.held) merged.push(chosen)
  }
  for (const row of cached ?? []) {
    if (!seen.has(row.noteId) && !row.held && written.has(row.noteId)) {
      merged.push(row)
      kept = true
    }
  }
  for (const [noteId, row] of written) {
    if (!seen.has(noteId) && !byId.has(noteId) && !row.held) {
      merged.push(row)
      kept = true
    }
  }
  return { rows: merged.sort(compareRows), kept }
}

// Rows written locally while a fetch is running. The fetch may lack the row or return an older copy.
// The records are removed when the fetch ends.
interface Write {
  epoch: number
  row: DatabaseRow
}
let epoch = 0
const listFetches = new Map<string, number>()
const listWrites = new Map<string, Map<string, Write>>()
const rowFetches = new Map<string, number>()
const rowWrites = new Map<string, Write>()
const movesSent = new Map<string, number>()
let lastMoveNumber = 0

const rowId = (databaseId: string, noteId: string) => `${databaseId}\u0000${noteId}`

function leave(counts: Map<string, number>, key: string): boolean {
  const left = (counts.get(key) ?? 1) - 1
  if (left > 0) counts.set(key, left)
  else counts.delete(key)
  return left <= 0
}

function noteWritten(databaseId: string, row: DatabaseRow): void {
  epoch += 1
  const write = { epoch, row }
  if (listFetches.has(databaseId)) {
    let notes = listWrites.get(databaseId)
    if (!notes) listWrites.set(databaseId, (notes = new Map()))
    notes.set(row.noteId, write)
  }
  const id = rowId(databaseId, row.noteId)
  if (rowFetches.has(id)) rowWrites.set(id, write)
}

/** The timeout lets the running fetch put its result in the cache first. */
function refetchAfterLanding(client: QueryClient, queryKey: readonly unknown[]): void {
  setTimeout(() => void client.invalidateQueries({ queryKey, exact: true }), 0)
}

/**
 * The rows query function. It merges the fetched list with the cache. An older response cannot undo an edit.
 * It fetches once more if a local row was kept.
 */
export async function fetchRowsMerged(
  client: QueryClient,
  databaseId: string,
  rowsKey: readonly unknown[],
  fetchRows: () => Promise<DatabaseRow[]>,
): Promise<DatabaseRow[]> {
  const began = epoch
  listFetches.set(databaseId, (listFetches.get(databaseId) ?? 0) + 1)
  try {
    const fetched = await fetchRows()
    const written = new Map<string, DatabaseRow>()
    for (const [noteId, write] of listWrites.get(databaseId) ?? []) if (write.epoch > began) written.set(noteId, write.row)
    const { rows, kept } = mergeFetchedRows(client.getQueryData<DatabaseRow[]>(rowsKey), fetched, written)
    if (kept) refetchAfterLanding(client, rowsKey)
    return rows
  } finally {
    if (leave(listFetches, databaseId)) listWrites.delete(databaseId)
  }
}

export async function fetchRowMerged(
  client: QueryClient,
  databaseId: string,
  noteId: string,
  rowKey: readonly unknown[],
  fetchRow: () => Promise<DatabaseRow>,
): Promise<DatabaseRow> {
  const began = epoch
  const id = rowId(databaseId, noteId)
  rowFetches.set(id, (rowFetches.get(id) ?? 0) + 1)
  try {
    const fetched = await fetchRow()
    const cached = client.getQueryData<DatabaseRow>(rowKey)
    const write = rowWrites.get(id)
    if (write === undefined || write.epoch <= began) return mergeRow(cached, fetched)

    if (write.row.held) {
      refetchAfterLanding(client, rowKey)
      return fetched
    }
    const local = cached ?? write.row
    if (differs(local, fetched)) refetchAfterLanding(client, rowKey)
    return isLaterStamp(fetched.updatedAt, local.updatedAt) ? fetched : local
  } finally {
    if (leave(rowFetches, id)) rowWrites.delete(id)
  }
}

/** Returns a number to pass to {@link finishMove}. Each view is counted separately because a move only changes one view. */
export function startMove(databaseId: string, noteId: string): number {
  const id = rowId(databaseId, noteId)
  const number = ++lastMoveNumber
  movesSent.set(id, number)
  return number
}

/** Call this for failed moves too. True if no later move of this row in this view was sent. */
export function finishMove(databaseId: string, noteId: string, number: number): boolean {
  const id = rowId(databaseId, noteId)
  const latest = movesSent.get(id) === number
  if (latest) movesSent.delete(id)
  return latest
}

export function rowsCacheEntriesForTests(): number {
  return listFetches.size + listWrites.size + rowFetches.size + rowWrites.size + movesSent.size
}

export function resetRowsCacheForTests(): void {
  listFetches.clear()
  listWrites.clear()
  rowFetches.clear()
  rowWrites.clear()
  movesSent.clear()
  lastMoveNumber = 0
}

/**
 * Writes a mutation's response to the cached list and row. Missing caches are not created. A held row is removed
 * from the list. A move does not change `updatedAt`. Cell responses keep the cached positions. Move responses only
 * change the position in that view.
 */
export function writeRowToCaches(
  client: QueryClient,
  databaseId: string,
  row: DatabaseRow,
  keys: { rows: readonly unknown[]; row: readonly unknown[] },
  kind: "create" | "cells" | "move",
): void {
  const list = client.getQueryData<DatabaseRow[]>(keys.rows)
  const single = client.getQueryData<DatabaseRow>(keys.row)
  const known = list?.find((candidate) => candidate.noteId === row.noteId) ?? single
  const incoming = kind === "cells" && known ? { ...row, sortKey: known.sortKey } : row
  const takeSortKey = kind === "move"

  noteWritten(databaseId, incoming)
  client.setQueryData<DatabaseRow[]>(keys.rows, (current) =>
    current === undefined ? undefined : mergeRowIntoList(current, incoming, takeSortKey),
  )

  if (single === undefined) return
  if (incoming.held) client.removeQueries({ queryKey: keys.row, exact: true })
  else client.setQueryData<DatabaseRow>(keys.row, mergeAnswer(single, incoming, takeSortKey))
}

/** Same rules as {@link writeRowToCaches}. The list is rebuilt once instead of once per row. */
export function writeRowsToCaches(
  client: QueryClient,
  databaseId: string,
  rows: readonly DatabaseRow[],
  keys: { rows: readonly unknown[]; row: (noteId: string) => readonly unknown[] },
  kind: "create" | "cells",
): void {
  if (rows.length === 0) return
  const list = client.getQueryData<DatabaseRow[]>(keys.rows)
  const byId = list === undefined ? undefined : new Map(list.map((row) => [row.noteId, row]))
  let reorder = false
  const kept = new Map<string, DatabaseRow | null>()

  for (const row of rows) {
    const singleKey = keys.row(row.noteId)
    const single = client.getQueryData<DatabaseRow>(singleKey)
    const known = byId?.get(row.noteId) ?? single
    const incoming = kind === "cells" && known ? { ...row, sortKey: known.sortKey } : row
    noteWritten(databaseId, incoming)

    if (byId) {
      const existing = byId.get(row.noteId)
      const merged = mergeAnswer(existing, incoming, false)
      if (merged.held) {
        if (existing) reorder = true
        kept.set(row.noteId, null)
      } else {
        if (!existing) reorder = true
        kept.set(row.noteId, merged)
      }
    }

    if (single === undefined) continue
    if (incoming.held) client.removeQueries({ queryKey: singleKey, exact: true })
    else client.setQueryData<DatabaseRow>(singleKey, mergeAnswer(single, incoming, false))
  }

  if (!byId) return
  for (const [noteId, row] of kept) {
    if (row === null) byId.delete(noteId)
    else byId.set(noteId, row)
  }
  const next = [...byId.values()]
  client.setQueryData<DatabaseRow[]>(keys.rows, reorder ? next.sort(compareRows) : next)
}
