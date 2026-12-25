/** Duplicates and trashes rows. Each action is one history entry. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"
import type { TrashActionDto } from "@/trash/types"
import { useUndoDelete } from "@/trash/undo"

import { databaseRowsKey, useDuplicateDatabaseRow, useTrashDatabaseRows, type DatabaseRow } from "./api"
import { MAX_TRASH_ROWS } from "./batch"
import { attachToast, beginEntry, undo, type Part } from "./history"
import { useHistoryApi } from "./use-history"

const BUSY_DELAY = 500

/** Shows a progress toast if the work takes a while. Call the returned function when done. */
export function showWhileBusy(text: string): () => void {
  let toastId: string | undefined
  const timer = window.setTimeout(() => {
    toastId = toast.progress(text)
  }, BUSY_DELAY)
  return () => {
    window.clearTimeout(timer)
    if (toastId !== undefined) toast.dismiss(toastId)
  }
}

export interface RowVerbs {
  /** Null if the host refused. */
  duplicate: (databaseId: string, noteId: string) => Promise<DatabaseRow | null>
  /** True if every row went to the trash. */
  trash: (databaseId: string, noteIds: readonly string[]) => Promise<boolean>
}

export const createdPart = (rows: readonly DatabaseRow[]): Part => ({
  kind: "rows-created",
  rows: rows.map(({ noteId, title, values }) => ({ noteId, title, values })),
  batchIds: [],
})

export function useRowVerbs(): RowVerbs {
  const t = useT()
  const client = useQueryClient()
  useHistoryApi()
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
        const endBusy = noteIds.length > 1 ? showWhileBusy(t("Trash", "MovingManyFormat", { 0: noteIds.length })) : undefined
        for (let at = 0; at < noteIds.length; at += MAX_TRASH_ROWS) {
          try {
            const { action } = await trashRows({ databaseId, noteIds: noteIds.slice(at, at + MAX_TRASH_ROWS) })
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
        endBusy?.()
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
