/** Duplicates and trashes rows. Each action is one history entry. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"
import type { TrashActionDto } from "@/trash/types"
import { useUndoDelete } from "@/trash/undo"

import { databaseRowsKey, useDuplicateDatabaseRow, useTrashDatabaseRows, type DatabaseRow } from "./api"
import { attachToast, beginEntry, undo, type Part } from "./history"

/** The most rows the host trashes in one call. */
export const TRASH_CHUNK = 1000

export interface RowVerbs {
  /** Null if the host refused. */
  duplicate: (databaseId: string, noteId: string) => Promise<DatabaseRow | null>
  /** True if every row went to the trash. */
  trash: (databaseId: string, noteIds: readonly string[]) => Promise<boolean>
}

export const createdPart = (rows: readonly DatabaseRow[]): Part => ({
  kind: "rows-created",
  rows: rows.map((row) => ({ noteId: row.noteId, updatedAt: row.updatedAt, title: row.title })),
  batchIds: [],
})

export function useRowVerbs(): RowVerbs {
  const t = useT()
  const client = useQueryClient()
  const offerUndo = useUndoDelete()
  const duplicateRow = useDuplicateDatabaseRow().mutateAsync
  const trashRows = useTrashDatabaseRows().mutateAsync

  return useMemo<RowVerbs>(
    () => ({
      duplicate: async (databaseId, noteId) => {
        const recorder = beginEntry(databaseId, "Rows")
        try {
          const row = await duplicateRow({ databaseId, noteId })
          recorder.add(createdPart([row]))
          recorder.finish()
          return row
        } catch {
          recorder.cancel()
          return null
        }
      },
      trash: async (databaseId, noteIds) => {
        // One toast for all chunks. Undo restores every batch.
        const entries: TrashActionDto["entries"] = []
        const batches: string[] = []
        let skippedCount = 0
        let failed = false
        const recorder = beginEntry(databaseId, "Rows")
        for (let at = 0; at < noteIds.length; at += TRASH_CHUNK) {
          try {
            const { action } = await trashRows({ databaseId, noteIds: noteIds.slice(at, at + TRASH_CHUNK) })
            entries.push(...action.entries)
            // There is no batch to undo if the rows were already in the trash.
            if (action.entries.length > 0) batches.push(action.batchId)
            skippedCount += action.skippedCount
            // Some rows failed. Offer undo for the ones that were trashed and stop.
            if ((action.failedCount ?? 0) > 0) {
              failed = true
              break
            }
          } catch {
            failed = true
            break
          }
        }
        if (batches.length > 0) {
          recorder.add({ kind: "rows-trashed", noteIds: entries.map((entry) => entry.itemId), batchIds: batches })
          recorder.finish()
          const toastId = offerUndo({ batchId: batches.join(","), entries, skippedCount }, () => void undo(databaseId, recorder.entryId))
          if (toastId !== undefined) attachToast(databaseId, recorder.entryId, toastId)
        } else {
          recorder.cancel()
        }
        if (failed) {
          toast.warning(t("App", "MutationErrorTitle"))
          void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
        }
        return !failed
      },
    }),
    [t, client, offerUndo, duplicateRow, trashRows],
  )
}
