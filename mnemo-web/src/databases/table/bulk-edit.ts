/** The writes for one edit to every selected row. */

import type { DatabaseRow } from "../api"
import type { BatchCell, BatchWrite } from "../batch"
import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { emptyCounts, type Plan } from "./range-plan"

export type BulkEdit =
  /** Null clears the value on every row. */
  | { readonly kind: "set"; readonly cell: BatchCell | null }
  /** Adds or removes an option on every row. */
  | { readonly kind: "multi"; readonly optionId: string; readonly add: boolean }
  /** Checks every box, or unchecks all when all are checked. */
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

/** Undefined means the rows differ. Null means empty. */
export function sharedCell(rows: readonly DatabaseRow[], property: Property): ReturnType<typeof read> | undefined {
  if (rows.length === 0) return undefined
  const first = read(rows[0], property)
  const key = JSON.stringify(first)
  return rows.every((row) => JSON.stringify(read(row, property)) === key) ? first : undefined
}

/** Skips when the text is unchanged or an empty field stays empty. A field with mixed values opens empty. */
export function bulkAnswer(answer: string | null, opened: string): "skip" | "write" {
  if (answer === null || answer === opened) return "skip"
  if (answer.trim() === "" && opened === "") return "skip"
  return "write"
}
