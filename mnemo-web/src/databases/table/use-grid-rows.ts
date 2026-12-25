/** The lines of the table and the lookups that come from them. */

import { useMemo } from "react"

import type { DatabaseRow } from "../api"
import { dragItemsOf, entriesOf } from "../layout/row-entries"
import type { Property, View } from "../model/schema"
import type { ViewGroupResult } from "../view/engine"
import type { CellEditing } from "./cell-editing"
import { freezeGroups } from "./frozen-groups"
import type { GridLayout } from "./grid-keys"

export function useGridRows({
  groups,
  frozen,
  cellEditing,
  collapsed,
  columns,
  view,
  editable,
  canEdit,
}: {
  groups: readonly ViewGroupResult[]
  /** The groups when a cell editor opened. Null when none is open. */
  frozen: readonly ViewGroupResult[] | null
  cellEditing: CellEditing | null
  collapsed: ReadonlySet<string>
  columns: readonly Property[]
  view: View
  editable: boolean
  /** Adds the "+ New" lines. */
  canEdit: boolean
}) {
  const anyCalc = columns.some((property) => view.calcs?.[property.id] !== undefined)
  const shownGroups = useMemo(
    () => (frozen && cellEditing ? freezeGroups(frozen, groups, cellEditing.rows) : groups),
    [frozen, groups, cellEditing],
  )
  // A grouped table would show an empty footer under every group. Calculate is also in the column menu.
  const isGrouped = shownGroups.some((group) => group.key !== "all")
  const entries = useMemo(
    () => entriesOf(shownGroups, collapsed, { newLine: canEdit, footer: anyCalc || (canEdit && !isGrouped) }),
    [shownGroups, collapsed, canEdit, anyCalc, isGrouped],
  )
  const layout = useMemo<GridLayout>(() => {
    const rows = entries.filter((entry) => entry.kind === "row")
    return {
      rowIds: rows.map((entry) => entry.row.noteId),
      groupKeys: rows.map((entry) => entry.groupKey),
      columnIds: columns.map((property) => property.id),
      titleColumnId: columns.find((property) => property.type === "title")?.id ?? null,
      editable,
    }
  }, [entries, columns, editable])
  const rowEntries = useMemo(() => entries.flatMap((entry, index) => (entry.kind === "row" ? [index] : [])), [entries])
  const entryIndexOf = useMemo(() => {
    const indexes = new Map<string, number>()
    entries.forEach((entry, index) => {
      if (entry.kind === "row" && !indexes.has(entry.row.noteId)) indexes.set(entry.row.noteId, index)
    })
    return indexes
  }, [entries])
  const rowOf = useMemo(() => {
    const rows = new Map<string, DatabaseRow>()
    for (const entry of entries) if (entry.kind === "row") rows.set(entry.row.noteId, entry.row)
    return rows
  }, [entries])
  // Number of data rows before each entry. Group headers are not counted.
  const rowsBefore = useMemo(() => {
    const counts = [0]
    for (const entry of entries) counts.push(counts[counts.length - 1] + (entry.kind === "row" ? 1 : 0))
    return counts
  }, [entries])
  const allRowIds = useMemo(() => [...new Set(shownGroups.flatMap((group) => group.rows.map((row) => row.noteId)))], [shownGroups])
  const dragItems = useMemo(() => dragItemsOf(entries), [entries])

  return { entries, layout, rowEntries, entryIndexOf, rowOf, rowsBefore, allRowIds, dragItems }
}
