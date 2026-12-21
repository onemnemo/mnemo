/** Duplicating and trashing rows of any database, from a view or from the row's own page. Each is one history entry. */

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
const BUSY_DELAY = 500

/** Says that a run over many rows is going once it has taken a moment. Returns what to call when it is over. */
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
  /** The copy, or null when the host refused. */
  duplicate: (databaseId: string, noteId: string) => Promise<DatabaseRow | null>
  /** Whether every row went to the trash. */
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
        // One toast for the whole delete: the chunks' batch ids are joined, and an undo restores each.
        const entries: TrashActionDto["entries"] = []
        const batches: string[] = []
        let skippedCount = 0
        let failed = false
        const recorder = beginEntry(databaseId, "Rows")
        const endBusy = noteIds.length > 1 ? showWhileBusy(t("Trash", "MovingManyFormat", { 0: noteIds.length })) : undefined
        for (let at = 0; at < noteIds.length; at += TRASH_CHUNK) {
          try {
            const { action } = await trashRows({ databaseId, noteIds: noteIds.slice(at, at + TRASH_CHUNK) })
            entries.push(...action.entries)
            // With every row in the trash already there is no batch to put back.
            if (action.entries.length > 0) batches.push(action.batchId)
            skippedCount += action.skippedCount
            // A trash that failed partway took the rows before the failing one: offer those back and stop.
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
