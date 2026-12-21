/**
 * The one place that writes into a database's cached row list and single-row copies. Every write, a
 * fetch result or a mutation response, keeps per row the copy with the later `updatedAt` and keeps
 * the list in (sortKey, noteId) order, which is the order of a view no row has a place in. A response
 * that arrives late cannot put an older row back.
 * No React in here.
 */

import type { QueryClient } from "@tanstack/react-query"

import type { DatabaseRow } from "./api"

const HOST_UTC_STAMP = /(Z|\+00:00)$/

/**
 * Whether the first stamp is later than the second. The host writes UTC stamps of one fixed length with
 * seven fractional digits, so two of those compare as text. Anything else falls back to `Date.parse`,
 * which drops digits finer than a millisecond.
 */
export function isLaterStamp(a: string, b: string): boolean {
  if (a.length === b.length && HOST_UTC_STAMP.test(a) && HOST_UTC_STAMP.test(b)) return a > b
  return Date.parse(a) > Date.parse(b)
}

/** The host's `ORDER BY SortKey, NoteId`, by UTF-16 code unit. */
export function compareRows(a: DatabaseRow, b: DatabaseRow): number {
  if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1
  if (a.noteId !== b.noteId) return a.noteId < b.noteId ? -1 : 1
  return 0
}

/**
 * The copy with the later `updatedAt`; on a tie the incoming one. A move does not change `updatedAt`, so
 * the places have their own rules: see {@link writeRowToCaches}.
 */
export function mergeRow(existing: DatabaseRow | undefined, incoming: DatabaseRow): DatabaseRow {
  if (existing === undefined) return incoming
  return isLaterStamp(existing.updatedAt, incoming.updatedAt) ? existing : incoming
}

/** What a mutation answered with: a new row, cells, or the place of a row in one view. */
export type RowAnswer = "create" | "cells" | { readonly viewId: string }

function sameOrders(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  if (a === b) return true
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/** The row with its key in one view set, or removed when `key` is undefined. */
function withPlace(row: DatabaseRow, viewId: string, key: string | undefined): DatabaseRow {
  if (row.orders[viewId] === key) return row
  const orders = { ...row.orders }
  if (key === undefined) delete orders[viewId]
  else orders[viewId] = key
  return { ...row, orders }
}

/** The merged row, with the incoming place in the view when the incoming row is a move answer. */
function mergeAnswer(existing: DatabaseRow | undefined, incoming: DatabaseRow, movedIn: string | null): DatabaseRow {
  const kept = mergeRow(existing, incoming)
  return movedIn === null ? kept : withPlace(kept, movedIn, incoming.orders[movedIn])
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

/** The list with one row written in. A held row is removed. The input is not changed. */
export function mergeRowIntoList(
  list: readonly DatabaseRow[],
  incoming: DatabaseRow,
  movedIn: string | null = null,
): DatabaseRow[] {
  const at = list.findIndex((row) => row.noteId === incoming.noteId)
  const existing = at === -1 ? undefined : list[at]
  const kept = mergeAnswer(existing, incoming, movedIn)
  const next = at === -1 ? list.slice() : [...list.slice(0, at), ...list.slice(at + 1)]
  if (!kept.held) insertSorted(next, kept)
  return next
}

function samePlaces(a: DatabaseRow, b: DatabaseRow): boolean {
  return a.sortKey === b.sortKey && sameOrders(a.orders, b.orders)
}

function differs(local: DatabaseRow, fetched: DatabaseRow): boolean {
  return isLaterStamp(local.updatedAt, fetched.updatedAt) || isLaterStamp(fetched.updatedAt, local.updatedAt) || !samePlaces(local, fetched)
}

const NO_WRITES: ReadonlyMap<string, DatabaseRow> = new Map()

/**
 * A fetched list against the cached one. Each fetched row merges with its cached copy by `updatedAt`.
 * A row in `written` was written locally after the fetch began: its local copy (the cached one, else the
 * written one) stays unless the fetched one is strictly later, because a move does not change
 * `updatedAt` and the fetch may predate the write. Such a row the fetch left out stays too; any other
 * cached row the fetch left out is dropped. `kept` says a local copy outlived the fetch, so the fetch
 * may not match the host.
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
        if (!samePlaces(row, local)) kept = true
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

// Rows written locally while a fetch of their list or of themselves is running. Such a fetch may have
// been answered before the write, so it can lack the row or hold an older copy. The records exist only
// while a fetch runs.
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
const placeId = (databaseId: string, noteId: string, viewId: string) => `${databaseId}\u0000${noteId}\u0000${viewId}`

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

/** Reads the host again once the running fetch has put its result in the cache. */
function refetchAfterLanding(client: QueryClient, queryKey: readonly unknown[]): void {
  setTimeout(() => void client.invalidateQueries({ queryKey, exact: true }), 0)
}

/**
 * Runs a list fetch and merges its result with what the cache holds when it lands. Used as the rows
 * query function, so a refetch begun before an edit cannot put an older row back. When a local copy
 * outlived the fetch, the list is read once more so it settles on the host's state.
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

/** The single-row counterpart of {@link fetchRowsMerged}. */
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

/**
 * Counts a move of a row in one view being sent and returns its number for {@link finishMove}. Numbers
 * never repeat. Moves in two views do not wait for each other, since each answer changes one view.
 */
export function startMove(databaseId: string, noteId: string, viewId: string): number {
  const id = placeId(databaseId, noteId, viewId)
  const number = ++lastMoveNumber
  movesSent.set(id, number)
  return number
}

/** Ends a move, answered or failed. True when no later move of the row in the view has been sent since. */
export function finishMove(databaseId: string, noteId: string, viewId: string, number: number): boolean {
  const id = placeId(databaseId, noteId, viewId)
  const latest = movesSent.get(id) === number
  if (latest) movesSent.delete(id)
  return latest
}

/** How many fetch and move records are held. Zero when nothing is in flight. */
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
 * Writes a row a mutation answered with into the cached list and the cached single row. A cache nobody
 * has read is left alone, since a later read fetches it. A held row leaves the list.
 *
 * The places have one owner at a time: a cells answer keeps the cached row's places, since the host
 * answered it before or after a move that does not change `updatedAt`, and a move answer brings the place
 * in its view and nothing else.
 */
export function writeRowToCaches(
  client: QueryClient,
  databaseId: string,
  row: DatabaseRow,
  keys: { rows: readonly unknown[]; row: readonly unknown[] },
  kind: RowAnswer,
): void {
  const list = client.getQueryData<DatabaseRow[]>(keys.rows)
  const single = client.getQueryData<DatabaseRow>(keys.row)
  const known = list?.find((candidate) => candidate.noteId === row.noteId) ?? single
  const movedIn = typeof kind === "object" ? kind.viewId : null
  const incoming = kind !== "create" && known ? keepPlaces(row, known, movedIn) : row

  noteWritten(databaseId, incoming)
  client.setQueryData<DatabaseRow[]>(keys.rows, (current) =>
    current === undefined ? undefined : mergeRowIntoList(current, incoming, movedIn),
  )

  if (single === undefined) return
  // A held row stays here, since its page may be open.
  client.setQueryData<DatabaseRow>(keys.row, mergeAnswer(single, incoming, movedIn))
}

/** The answer with the cached places, but the one in the view it moved in. */
function keepPlaces(row: DatabaseRow, known: DatabaseRow, movedIn: string | null): DatabaseRow {
  const kept = { ...row, sortKey: known.sortKey, orders: known.orders }
  return movedIn === null ? kept : withPlace(kept, movedIn, row.orders[movedIn])
}

/**
 * Gives `toViewId` the row order of `fromViewId` in the cached list, as the host does when it copies a
 * view. A list nobody has read is left alone.
 */
export function copyViewOrder(client: QueryClient, rowsKey: readonly unknown[], fromViewId: string, toViewId: string): void {
  client.setQueryData<DatabaseRow[]>(rowsKey, (current) =>
    current?.map((row) => withPlace(row, toViewId, row.orders[fromViewId])),
  )
}

/**
 * Writes the rows a batch answered with into the cached list in one pass, and into the cached single
 * rows that exist. Per row the rules of {@link writeRowToCaches} hold: the later `updatedAt` wins, a
 * cells answer keeps the cached places, a held row leaves the list, and every row is noted so a fetch in
 * flight cannot put an older copy back. The list is rebuilt once through a map by note id, not once per row.
 */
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
    const incoming = kind === "cells" && known ? keepPlaces(row, known, null) : row
    noteWritten(databaseId, incoming)

    if (byId) {
      const existing = byId.get(row.noteId)
      const merged = mergeAnswer(existing, incoming, null)
      if (merged.held) {
        if (existing) reorder = true
        kept.set(row.noteId, null)
      } else {
        if (!existing) reorder = true
        kept.set(row.noteId, merged)
      }
    }

    if (single === undefined) continue
    client.setQueryData<DatabaseRow>(singleKey, mergeAnswer(single, incoming, null))
  }

  if (!byId) return
  for (const [noteId, row] of kept) {
    if (row === null) byId.delete(noteId)
    else byId.set(noteId, row)
  }
  const next = [...byId.values()]
  client.setQueryData<DatabaseRow[]>(keys.rows, reorder ? next.sort(compareRows) : next)
}
