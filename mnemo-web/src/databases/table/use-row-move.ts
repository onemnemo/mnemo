import { useCallback, useEffect, useState } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import type { DatabaseRow } from "../api"
import { attachToast, undo } from "../history"
import { groupLabelText } from "../layout/group-name"
import type { DatabaseSchema, View } from "../model/schema"
import { groupPropertyOf } from "../view/engine"
import type { RowMove } from "./row-drag"
import type { RowActions } from "./use-row-actions"

/** Moves a dropped row or card. */
export function useRowMove({
  databaseId,
  schema,
  view,
  rows,
  shownIds,
  isBoard,
  rowActions,
}: {
  databaseId: string
  schema: DatabaseSchema | undefined
  view: View | undefined
  rows: readonly DatabaseRow[] | undefined
  shownIds: ReadonlySet<string>
  isBoard: boolean
  rowActions: RowActions | null
}): (move: RowMove) => void {
  const t = useT()
  // Show a toast if a filter hides a card after it is dropped.
  const [movedAway, setMovedAway] = useState<{ rowId: string; entryId: number; groupKey: string } | null>(null)
  const moveRow = useCallback(
    (move: RowMove) => {
      void rowActions?.move(move).then((entryId) => {
        if (isBoard && entryId !== null && move.place.groupKey !== move.sourceGroupKey) setMovedAway({ rowId: move.rowId, entryId, groupKey: move.place.groupKey })
      })
    },
    [rowActions, isBoard],
  )
  useEffect(() => {
    if (movedAway === null) return
    setMovedAway(null)
    if (shownIds.has(movedAway.rowId) || !rows?.some((row) => row.noteId === movedAway.rowId) || !schema || !view) return
    const property = groupPropertyOf(view, schema)
    const group = { key: movedAway.groupKey, value: null, rows: [], calcs: {} }
    const text = t("NotesEditor", "DatabaseCardMovedHidden", { column: groupLabelText(group, property, t) })
    const toastId = toast.action(text, { primary: { label: t("Common", "Undo"), onClick: () => void undo(databaseId, movedAway.entryId) } })
    attachToast(databaseId, movedAway.entryId, toastId)
  }, [movedAway, shownIds, rows, schema, view, t, databaseId])

  return moveRow
}
