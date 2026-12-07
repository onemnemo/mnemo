/**
 * Cell writes that have been sent and not answered, held per database. A view reads rows with these
 * applied on top, so the value shows at once and a refetch landing mid-edit cannot hide it. An entry
 * leaves when its mutation settles. Rolling back a failed write is dropping its entries: a later
 * pending write to the same cell stays on top and the stored row shows through everywhere else.
 * No React in here; `useSyncExternalStore` reads it through `subscribePending` and `getPending`.
 */

import { notifyManager } from "@tanstack/react-query"

import type { CellValue } from "./model/cell"
import type { DatabaseRow, WritableCell } from "./api"

export interface PendingCell {
  readonly noteId: string
  readonly propertyId: string
  readonly mutationId: number
  /** The cell being written, or null for a cell being cleared. */
  readonly value: WritableCell | null
}

/**
 * The cells of one batch write: one entry however many cells it holds, so adding it copies the list of
 * entries once and not once per cell. `null` is a cell being cleared.
 */
export interface PendingBatch {
  readonly mutationId: number
  readonly cells: ReadonlyMap<string, ReadonlyMap<string, WritableCell | null>>
}

export type PendingEntry = PendingCell | PendingBatch

const isBatch = (entry: PendingEntry): entry is PendingBatch => "cells" in entry

const NONE: readonly PendingEntry[] = Object.freeze([])
const byDatabase = new Map<string, readonly PendingEntry[]>()
const listeners = new Set<() => void>()
let lastMutationId = 0

function emit(): void {
  for (const listener of [...listeners]) listener()
}

export function nextMutationId(): number {
  lastMutationId += 1
  return lastMutationId
}

export function subscribePending(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The pending cells of a database. The same array comes back until something changes. */
export function getPending(databaseId: string | undefined): readonly PendingEntry[] {
  return (databaseId === undefined ? undefined : byDatabase.get(databaseId)) ?? NONE
}

export function addPending(
  databaseId: string,
  mutationId: number,
  noteId: string,
  change: { set?: Readonly<Record<string, WritableCell>>; clear?: readonly string[] },
): void {
  const added: PendingCell[] = []
  for (const [propertyId, value] of Object.entries(change.set ?? {})) added.push({ noteId, propertyId, mutationId, value })
  for (const propertyId of change.clear ?? []) added.push({ noteId, propertyId, mutationId, value: null })
  if (added.length === 0) return
  byDatabase.set(databaseId, [...getPending(databaseId), ...added])
  emit()
}

/** Adds the cells of a batch write as one entry. A batch that names no cell adds nothing. */
export function addPendingBatch(
  databaseId: string,
  mutationId: number,
  cells: ReadonlyMap<string, ReadonlyMap<string, WritableCell | null>>,
): void {
  if (cells.size === 0) return
  byDatabase.set(databaseId, [...getPending(databaseId), { mutationId, cells }])
  emit()
}

/**
 * Drops a mutation's entries once the cache has its answer, and with them the entries of earlier
 * mutations to the same cells: the answer is newer than those values, and showing one again before its
 * own answer lands would flash an old value. The change is queued behind the query cache's own
 * notifications, so a view sees the stored row and the end of the overlay in one render.
 */
export function settlePending(databaseId: string, mutationId: number): void {
  notifyManager.schedule(() => {
    const current = getPending(databaseId)
    const settled = current.filter((entry) => entry.mutationId === mutationId)
    if (settled.length === 0) return

    const singles = new Set<string>()
    const batches: PendingBatch[] = []
    for (const entry of settled) {
      if (isBatch(entry)) batches.push(entry)
      else singles.add(`${entry.noteId}\u0000${entry.propertyId}`)
    }
    const covers = (noteId: string, propertyId: string) =>
      singles.has(`${noteId}\u0000${propertyId}`) || batches.some((batch) => batch.cells.get(noteId)?.has(propertyId))

    const kept: PendingEntry[] = []
    for (const entry of current) {
      if (entry.mutationId === mutationId) continue
      if (entry.mutationId > mutationId) {
        kept.push(entry)
      } else if (isBatch(entry)) {
        const pruned = pruneBatch(entry, covers)
        if (pruned) kept.push(pruned)
      } else if (!covers(entry.noteId, entry.propertyId)) {
        kept.push(entry)
      }
    }
    if (kept.length === 0) byDatabase.delete(databaseId)
    else byDatabase.set(databaseId, kept)
    emit()
  })
}

/** The batch without the cells a later write has answered for, the same batch when none are covered, null when none are left. */
function pruneBatch(batch: PendingBatch, covers: (noteId: string, propertyId: string) => boolean): PendingBatch | null {
  let any = false
  let all = true
  const cells = new Map<string, ReadonlyMap<string, WritableCell | null>>()
  for (const [noteId, row] of batch.cells) {
    let kept: Map<string, WritableCell | null> | undefined
    for (const [propertyId, value] of row) {
      if (covers(noteId, propertyId)) {
        all = false
        continue
      }
      ;(kept ??= new Map()).set(propertyId, value)
      any = true
    }
    if (kept) cells.set(noteId, kept)
  }
  if (all) return batch
  return any ? { mutationId: batch.mutationId, cells } : null
}

/** Databases with pending cells plus listeners left. Zero when nothing is in flight. */
export function pendingEntriesForTests(): number {
  return byDatabase.size + listeners.size
}

export function resetPendingForTests(): void {
  byDatabase.clear()
  listeners.clear()
  lastMutationId = 0
}

/** Rows with the pending cells on top; the later mutation wins a cell. Untouched rows keep their identity. */
export function applyPending(rows: readonly DatabaseRow[], pending: readonly PendingEntry[]): readonly DatabaseRow[] {
  if (pending.length === 0) return rows
  const byRow = new Map<string, Map<string, WritableCell | null>>()
  const rowOf = (noteId: string) => {
    let cells = byRow.get(noteId)
    if (!cells) byRow.set(noteId, (cells = new Map()))
    return cells
  }
  for (const entry of pending) {
    if (isBatch(entry)) {
      for (const [noteId, cells] of entry.cells) {
        const target = rowOf(noteId)
        for (const [propertyId, value] of cells) target.set(propertyId, value)
      }
    } else {
      rowOf(entry.noteId).set(entry.propertyId, entry.value)
    }
  }

  let changed = false
  const next = rows.map((row) => {
    const entries = byRow.get(row.noteId)
    if (!entries) return row
    changed = true
    const values: Record<string, CellValue> = { ...row.values }
    for (const [propertyId, value] of entries) {
      if (value === null) delete values[propertyId]
      else values[propertyId] = value
    }
    return { ...row, values }
  })
  return changed ? next : rows
}
