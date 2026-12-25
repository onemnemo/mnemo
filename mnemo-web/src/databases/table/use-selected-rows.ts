import { useCallback, useEffect, useMemo, useState } from "react"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import type { ViewResult } from "../view/engine"
import { pruneSelection } from "./row-select"
import type { RowActions } from "./use-row-actions"

const NO_IDS: ReadonlySet<string> = new Set()

/** The rows ticked in the open view, and what the view does to all of them. */
export function useSelectedRows({
  result,
  shownIds,
  collapsedHere,
  rowActions,
}: {
  result: ViewResult | undefined
  shownIds: ReadonlySet<string>
  collapsedHere: ReadonlySet<string>
  rowActions: RowActions | null
}) {
  const t = useT()
  const [rowSelection, setRowSelection] = useState<ReadonlySet<string>>(NO_IDS)
  const clearSelection = useCallback(() => setRowSelection(NO_IDS), [])
  useEffect(() => {
    setRowSelection((current) => pruneSelection(current, shownIds))
  }, [shownIds])
  const trashRows = useCallback(
    (ids: readonly string[]) => {
      setRowSelection((current) => {
        const next = new Set(current)
        for (const id of ids) next.delete(id)
        return next
      })
      void rowActions?.trash(ids)
    },
    [rowActions],
  )
  // Selected rows in display order. Rows in collapsed groups are not copied or edited.
  const openTicked = useMemo(() => {
    if (rowSelection.size === 0) return []
    const ids = new Set<string>()
    for (const group of result?.groups ?? []) {
      if (group.key !== "all" && collapsedHere.has(group.key)) continue
      for (const row of group.rows) if (rowSelection.has(row.noteId)) ids.add(row.noteId)
    }
    return [...ids]
  }, [rowSelection, result, collapsedHere])
  // Selected rows in collapsed groups.
  const hiddenTicked = rowSelection.size - openTicked.length

  const duplicateTicked = () => {
    if (hiddenTicked > 0) toast.info(tPlural(t, "NotesEditor", "DatabaseBulkCollapsed", hiddenTicked))
    void rowActions?.duplicateMany(openTicked)
  }

  return { rowSelection, setRowSelection, clearSelection, openTicked, hiddenTicked, trashRows, duplicateTicked }
}
