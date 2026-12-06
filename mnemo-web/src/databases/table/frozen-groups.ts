/** The rows a view showed when an editor opened, kept in place until it closes. Pure. */

import type { DatabaseRow } from "../api"
import type { ViewGroupResult } from "../view/engine"

/**
 * The groups and rows of `snapshot`, in its order, each row as it is now in `rows`. A row that is no longer
 * in `rows` (trashed, gone) drops out. Footer values come from the group of the same key in `current`, so
 * totals stay true while the rows hold still.
 */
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
