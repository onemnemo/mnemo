/**
 * Cell writes that are sent and not yet answered, per database. Views draw them on top of the stored rows.
 * An entry is removed when its mutation settles. Removing its entries also rolls back a failed write.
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

const NONE: readonly PendingCell[] = Object.freeze([])
const byDatabase = new Map<string, readonly PendingCell[]>()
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
export function getPending(databaseId: string | undefined): readonly PendingCell[] {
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

/**
 * Removes a mutation's entries once the cache has its answer. Also removes earlier entries for the same cells to avoid flashing an old value.
 * The change is queued after the query cache's notifications. A view then updates in one render.
 */
export function settlePending(databaseId: string, mutationId: number): void {
  notifyManager.schedule(() => {
    const current = getPending(databaseId)
    const cells = new Set<string>()
    for (const entry of current) if (entry.mutationId === mutationId) cells.add(`${entry.noteId}\u0000${entry.propertyId}`)
    const kept = current.filter(
      (entry) =>
        entry.mutationId !== mutationId &&
        !(entry.mutationId < mutationId && cells.has(`${entry.noteId}\u0000${entry.propertyId}`)),
    )
    if (kept.length === current.length) return
    if (kept.length === 0) byDatabase.delete(databaseId)
    else byDatabase.set(databaseId, kept)
    emit()
  })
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
export function applyPending(rows: readonly DatabaseRow[], pending: readonly PendingCell[]): readonly DatabaseRow[] {
  if (pending.length === 0) return rows
  const byRow = new Map<string, PendingCell[]>()
  for (const entry of pending) {
    const list = byRow.get(entry.noteId)
    if (list) list.push(entry)
    else byRow.set(entry.noteId, [entry])
  }

  let changed = false
  const next = rows.map((row) => {
    const entries = byRow.get(row.noteId)
    if (!entries) return row
    changed = true
    const values: Record<string, CellValue> = { ...row.values }
    for (const entry of entries) {
      if (entry.value === null) delete values[entry.propertyId]
      else values[entry.propertyId] = entry.value
    }
    return { ...row, values }
  })
  return changed ? next : rows
}
