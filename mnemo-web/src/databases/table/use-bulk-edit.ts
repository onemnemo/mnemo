/** The edit of one property on all selected rows. */

import { useCallback, useRef, useState } from "react"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { planBulk, type BulkEdit } from "./bulk-edit"
import type { CellWrites } from "./use-cell-writes"

export function useBulkEdit({
  rows,
  openTicked,
  hiddenTicked,
  writes,
}: {
  rows: readonly DatabaseRow[] | undefined
  openTicked: readonly string[]
  /** How many selected rows are in collapsed groups. */
  hiddenTicked: number
  writes: CellWrites
}) {
  // The row ids are fixed when the editor opens.
  const [bulk, setBulk] = useState<{ propertyId: string; rowIds: readonly string[]; collapsed: number; anchorId: string } | null>(null)
  const closeBulk = useCallback(() => setBulk(null), [])

  // A ref because some writes finish after the editor has closed. Creating an option is one.
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const rowsOf = (ids: readonly string[]) => {
    const byId = new Map((rowsRef.current ?? []).map((row) => [row.noteId, row]))
    return ids.flatMap((id) => byId.get(id) ?? [])
  }
  const applyBulk = (property: Property, rowIds: readonly string[], hidden: number, edit: BulkEdit) => {
    const plan = planBulk(rowsOf(rowIds), property, edit)
    void writes.applyPlan({ ...plan, counts: { ...plan.counts, collapsed: hidden } }, "edit")
  }
  const pickBulk = (property: Property, anchorId: string) => {
    if (property.type === "check") applyBulk(property, openTicked, hiddenTicked, { kind: "check" })
    else setBulk({ propertyId: property.id, rowIds: openTicked, collapsed: hiddenTicked, anchorId })
  }
  const bulkRows = bulk ? rowsOf(bulk.rowIds) : []

  return { bulk, bulkRows, closeBulk, applyBulk, pickBulk }
}
