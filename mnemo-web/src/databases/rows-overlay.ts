/**
 * Cell writes that are sent and not yet answered, per database. Views draw them on top of the stored rows.
 * An entry is removed when its mutation settles. Removing its entries also rolls back a failed write.
 */

import { notifyManager } from "@tanstack/react-query"

import type { CellValue } from "./model/cell"
import type { DatabaseRow, WritableCell } from "./api"

/** By row id and property id. Null means the cell is being cleared. */
type PendingCells = ReadonlyMap<string, ReadonlyMap<string, WritableCell | null>>

/** One entry for a whole write. Adding it copies the list once instead of once per cell. */
export interface PendingEntry {
  readonly mutationId: number
  readonly cells: PendingCells
}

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

/** Returns the same array until something changes. */
export function getPending(databaseId: string | undefined): readonly PendingEntry[] {
  return (databaseId === undefined ? undefined : byDatabase.get(databaseId)) ?? NONE
}

export function addPending(
  databaseId: string,
  mutationId: number,
  noteId: string,
  change: { set?: Readonly<Record<string, WritableCell>>; clear?: readonly string[] },
): void {
  const cells = new Map<string, WritableCell | null>(Object.entries(change.set ?? {}))
  for (const propertyId of change.clear ?? []) cells.set(propertyId, null)
  if (cells.size > 0) addPendingBatch(databaseId, mutationId, new Map([[noteId, cells]]))
}

export function addPendingBatch(databaseId: string, mutationId: number, cells: PendingCells): void {
  if (cells.size === 0) return
  byDatabase.set(databaseId, [...getPending(databaseId), { mutationId, cells }])
  emit()
}

/**
 * Removes a mutation's entries once the cache has its answer. Also removes earlier entries for the same cells to avoid flashing an old value.
 * The change is queued after the query cache's notifications. A view then updates in one render.
 */
export function settlePending(databaseId: string, mutationId: number): void {
  notifyManager.schedule(() => {
    const current = getPending(databaseId)
    const settled = current.filter((entry) => entry.mutationId === mutationId)
    if (settled.length === 0) return

    const covers = (noteId: string, propertyId: string) => settled.some((entry) => entry.cells.get(noteId)?.has(propertyId))
    const kept: PendingEntry[] = []
    for (const entry of current) {
      if (entry.mutationId === mutationId) continue
      const left = entry.mutationId > mutationId ? entry : pruneEntry(entry, covers)
      if (left) kept.push(left)
    }
    if (kept.length === 0) byDatabase.delete(databaseId)
    else byDatabase.set(databaseId, kept)
    emit()
  })
}

/** Returns the same entry if no cell is covered. Returns null if no cells are left. */
function pruneEntry(entry: PendingEntry, covers: (noteId: string, propertyId: string) => boolean): PendingEntry | null {
  let any = false
  let all = true
  const cells = new Map<string, ReadonlyMap<string, WritableCell | null>>()
  for (const [noteId, row] of entry.cells) {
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
  if (all) return entry
  return any ? { mutationId: entry.mutationId, cells } : null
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

/** A later mutation overrides an earlier one. Untouched rows keep their identity. */
export function applyPending(rows: readonly DatabaseRow[], pending: readonly PendingEntry[]): readonly DatabaseRow[] {
  if (pending.length === 0) return rows
  const byRow = new Map<string, Map<string, WritableCell | null>>()
  for (const entry of pending) {
    for (const [noteId, cells] of entry.cells) {
      let target = byRow.get(noteId)
      if (!target) byRow.set(noteId, (target = new Map()))
      for (const [propertyId, value] of cells) target.set(propertyId, value)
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
