/** The writes one edit makes to a property of every ticked row. Pure. */

import type { DatabaseRow } from "../api"
import type { BatchCell, BatchWrite } from "../batch"
import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { emptyCounts, type Plan } from "./range-plan"

export type BulkEdit =
  /** A value for every row, or null to clear them. */
  | { readonly kind: "set"; readonly cell: BatchCell | null }
  /** Adds an option to every row, or takes it off every row. */
  | { readonly kind: "multi"; readonly optionId: string; readonly add: boolean }
  /** Ticks every row, or unticks them when all are ticked. */
  | { readonly kind: "check" }

export function planBulk(rows: readonly DatabaseRow[], property: Property, edit: BulkEdit): Plan {
  const counts = emptyCounts()
  const writes: BatchWrite[] = []
  const allTicked = edit.kind === "check" && rows.every((row) => read(row, property)?.kind === "check" && (read(row, property) as { value: boolean }).value)
  for (const row of rows) {
    const held = read(row, property)
    if (held && (held.kind === "raw" || held.kind === "ref")) {
      counts.readOnly++
      continue
    }
    let write: BatchWrite
    if (edit.kind === "set") {
      write = edit.cell === null ? { noteId: row.noteId, clear: [property.id] } : { noteId: row.noteId, set: { [property.id]: edit.cell } }
    } else if (edit.kind === "check") {
      write = { noteId: row.noteId, set: { [property.id]: { kind: "check", value: !allTicked } } }
    } else {
      const ids = held?.kind === "multi" ? held.optionIds : []
      const next = edit.add ? (ids.includes(edit.optionId) ? ids : [...ids, edit.optionId]) : ids.filter((id) => id !== edit.optionId)
      if (next.length === ids.length && next.every((id, index) => id === ids[index])) continue
      write = next.length === 0 ? { noteId: row.noteId, clear: [property.id] } : { noteId: row.noteId, set: { [property.id]: { kind: "multi", optionIds: next } } }
    }
    writes.push(write)
    counts.written++
  }
  return { writes, newRows: [], afterRowId: undefined, counts }
}

/** The value every row holds for the property, or undefined when they differ. Null stands for empty. */
export function sharedCell(rows: readonly DatabaseRow[], property: Property): ReturnType<typeof read> | undefined {
  if (rows.length === 0) return undefined
  const first = read(rows[0], property)
  const key = JSON.stringify(first)
  return rows.every((row) => JSON.stringify(read(row, property)) === key) ? first : undefined
}

/**
 * What a typed answer to a bulk edit does. Nothing when it is the text the field opened with (no edit, no
 * write) or when it is empty over a field that opened empty, as a mixed one does. Otherwise it is the answer.
 */
export function bulkAnswer(answer: string | null, opened: string): "skip" | "write" {
  if (answer === null || answer === opened) return "skip"
  if (answer.trim() === "" && opened === "") return "skip"
  return "write"
}
