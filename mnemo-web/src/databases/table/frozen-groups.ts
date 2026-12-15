/** Keeps rows in place while an editor is open. */

import type { DatabaseRow } from "../api"
import type { ViewGroupResult } from "../view/engine"

/** Returns the snapshot's order with current row data. Removed rows are dropped. Footer values come from `current` to keep totals up to date. */
export function freezeGroups(
  snapshot: readonly ViewGroupResult[],
  current: readonly ViewGroupResult[],
  rows: readonly DatabaseRow[],
): ViewGroupResult[] {
  const byId = new Map(rows.filter((row) => !row.held).map((row) => [row.noteId, row]))
  const calcs = new Map(current.map((group) => [group.key, group.calcs]))
  return snapshot.map((group) => ({
    ...group,
    rows: group.rows.flatMap((row) => byId.get(row.noteId) ?? []),
    calcs: calcs.get(group.key) ?? group.calcs,
  }))
}
