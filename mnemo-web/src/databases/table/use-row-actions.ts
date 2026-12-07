/** The writes the row controls make: add, duplicate, trash and move, each with the view and schema it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo, useRef } from "react"

import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import type { TrashActionDto } from "@/trash/types"
import { restoreBatch, useTrashInvalidator } from "@/trash/api"
import { useUndoDelete } from "@/trash/undo"

import {
  databaseRowsKey,
  useCreateDatabaseRow,
  useDuplicateDatabaseRow,
  useEditDatabaseView,
  useMoveDatabaseRow,
  useSetDatabaseCells,
  useTrashDatabaseRows,
} from "../api"
import type { DatabaseSchema, View } from "../model/schema"
import { groupPropertyOf } from "../view/engine"
import { newRowCells, newRowClear } from "../view/newRow"
import { groupCellChange, type RowMove } from "./row-drag"

/** The most rows the host trashes in one call. */
const TRASH_CHUNK = 1000

export interface RowActions {
  /** Adds a row with the cells the view and group give it, after the row named or at the end. The id of the new row, or null when the host refused. */
  create: (groupKey: string, afterRowId?: string) => Promise<string | null>
  duplicate: (rowId: string) => void
  trash: (rowIds: readonly string[]) => Promise<void>
  move: (move: RowMove) => Promise<void>
  /** Puts back the rows the last delete took, as Ctrl+Z does. False when there is nothing to put back. */
  undoTrash: () => boolean
}

export function useRowActions(
  databaseId: string,
  schema: DatabaseSchema | undefined,
  view: View | undefined,
  /** The view orders its rows by a sort, so a placed row would not stay where it was dropped. */
  sorted: boolean,
): RowActions | null {
  const t = useT()
  const client = useQueryClient()
  const undo = useUndoDelete()
  const createRow = useCreateDatabaseRow().mutateAsync
  const duplicateRow = useDuplicateDatabaseRow().mutate
  const trashRows = useTrashDatabaseRows().mutateAsync
  const setCells = useSetDatabaseCells().mutate
  const moveRow = useMoveDatabaseRow().mutate
  const editView = useEditDatabaseView(databaseId).mutateAsync
  const invalidateTrash = useTrashInvalidator()
  // The batch of the last delete from this table, until it is put back.
  const lastTrash = useRef<string | null>(null)

  return useMemo<RowActions | null>(() => {
    if (!schema || !view) return null
    return {
      create: async (groupKey, afterRowId) => {
        const cells = newRowCells(view, schema, groupKey)
        const clear = newRowClear(view, schema, groupKey, cells)
        try {
          const row = await createRow({
            databaseId,
            ...(afterRowId === undefined ? {} : { afterRowId }),
            ...(Object.keys(cells).length === 0 ? {} : { cells }),
            ...(clear.length === 0 ? {} : { clear }),
          })
          return row.noteId
        } catch {
          return null
        }
      },
      duplicate: (noteId) => duplicateRow({ databaseId, noteId }),
      trash: async (noteIds) => {
        // One toast for the whole delete: the chunks' batch ids are joined, and an undo restores each.
        const entries: TrashActionDto["entries"] = []
        const batches: string[] = []
        let skippedCount = 0
        let failed = false
        for (let at = 0; at < noteIds.length; at += TRASH_CHUNK) {
          try {
            const { action } = await trashRows({ databaseId, noteIds: noteIds.slice(at, at + TRASH_CHUNK) })
            entries.push(...action.entries)
            batches.push(action.batchId)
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
        if (batches.length > 0) {
          lastTrash.current = batches.join(",")
          undo({ batchId: batches.join(","), entries, skippedCount })
        }
        if (failed) {
          toast.warning(t("App", "MutationErrorTitle"))
          void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
        }
      },
      undoTrash: () => {
        const batchId = lastTrash.current
        if (batchId === null) return false
        lastTrash.current = null
        void restoreBatch(batchId)
          .then((result) => {
            invalidateTrash()
            if (result.pendingCount > 0) toast.warning(t("Trash", "UndoIncomplete"))
          })
          .catch(() => toast.warning(t("Trash", "UndoFailed")))
        return true
      },
      move: async ({ rowId, sourceGroupKey, place }) => {
        // Another group's value goes in with the move, for the group types a drop can set.
        const change = place.groupKey === sourceGroupKey ? null : groupCellChange(groupPropertyOf(view, schema), place.groupKey)
        if (sorted) {
          const ok = await dialog.confirm({
            title: t("NotesEditor", "DatabaseSortRemoveTitle"),
            message: t("NotesEditor", "DatabaseSortRemoveBody"),
            confirmLabel: t("NotesEditor", "DatabaseSortRemoveConfirm"),
            cancelLabel: t("Common", "Cancel"),
          })
          if (!ok) return
          try {
            await editView({ databaseId, viewId: view.id, clear: ["sorts"] })
          } catch {
            return
          }
        }
        if (change) setCells({ databaseId, noteId: rowId, ...change })
        // The neighbours came from the sorted order, which the rows' stored order need not follow: one of them anchors the row.
        const where = sorted
          ? place.afterRowId === undefined
            ? { beforeRowId: place.beforeRowId }
            : { afterRowId: place.afterRowId }
          : { afterRowId: place.afterRowId, beforeRowId: place.beforeRowId }
        moveRow({ databaseId, noteId: rowId, ...where })
      },
    }
  }, [t, client, undo, invalidateTrash, schema, view, sorted, databaseId, createRow, duplicateRow, trashRows, setCells, moveRow, editView])
}
