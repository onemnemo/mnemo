/** Adds a row and starts editing its title once it is in the view. */

import { useCallback, useEffect, useRef, useState } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import type { DatabaseRow } from "../api"
import { attachToast } from "../history"
import type { RowActions } from "./use-row-actions"

export function useNewRow({
  databaseId,
  rows,
  shownIds,
  collapsedHere,
  rowActions,
  openRow,
  toggleGroup,
  toggleSearch,
}: {
  databaseId: string
  rows: readonly DatabaseRow[] | undefined
  shownIds: ReadonlySet<string>
  collapsedHere: ReadonlySet<string>
  rowActions: RowActions | null
  openRow: (noteId: string) => void
  toggleGroup: (groupKey: string) => void
  toggleSearch: (open: boolean) => void
}) {
  const t = useT()
  const [pendingEdit, setPendingEdit] = useState<string | null>(null)
  const [awaitingRow, setAwaitingRow] = useState(false)

  // A filter can hide a new row. Show a toast that opens it.
  const createdEntry = useRef<{ rowId: string; entryId: number } | null>(null)
  useEffect(() => {
    if (pendingEdit === null || shownIds.has(pendingEdit) || !rows?.some((row) => row.noteId === pendingEdit)) return
    setPendingEdit(null)
    const made = createdEntry.current
    if (made?.rowId !== pendingEdit) return
    createdEntry.current = null
    const toastId = toast.action(t("NotesEditor", "DatabaseRowCreatedHidden"), { primary: { label: t("NotesEditor", "DatabaseRowOpen"), onClick: () => openRow(made.rowId) } })
    attachToast(databaseId, made.entryId, toastId)
  }, [pendingEdit, rows, shownIds, t, openRow, databaseId])

  const createAndEdit = useCallback(
    (groupKey: string, afterRowId?: string, beforeRowId?: string) => {
      if (collapsedHere.has(groupKey)) toggleGroup(groupKey)
      if (!rowActions) return
      setAwaitingRow(true)
      void rowActions.create(groupKey, afterRowId, beforeRowId).then((made) => {
        setAwaitingRow(false)
        if (made === null) return
        createdEntry.current = made
        // Clear the search because it would hide the empty row.
        toggleSearch(false)
        setPendingEdit(made.rowId)
      })
    },
    [rowActions, collapsedHere, toggleGroup, toggleSearch],
  )
  const editStarted = useCallback(() => setPendingEdit(null), [])

  return { pendingEdit, awaitingRow, createAndEdit, editStarted }
}
