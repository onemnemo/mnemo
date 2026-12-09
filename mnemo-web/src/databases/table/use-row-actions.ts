/** The writes the row controls make: add, duplicate, trash and move, each with the view and schema it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import type { TrashActionDto } from "@/trash/types"
import { useUndoDelete } from "@/trash/undo"

import {
  type DatabaseRow,
  databaseRowsKey,
  useCreateDatabaseRow,
  useDuplicateDatabaseRow,
  useEditDatabaseView,
  useMoveDatabaseRow,
  useSetDatabaseCells,
  useTrashDatabaseRows,
} from "../api"
import { normalizeCell } from "../batch"
import { attachToast, beginEntry, type CellChange, type Part, undo as undoEntry } from "../history"
import { intoEntry } from "../history-schema"
import type { DatabaseSchema, View } from "../model/schema"
import { groupPropertyOf } from "../view/engine"
import { newRowCells, newRowClear } from "../view/newRow"
import { groupCellChange, type RowMove } from "./row-drag"

/** The most rows the host trashes in one call. */
const TRASH_CHUNK = 1000

export interface RowActions {
  /** Adds a row to the group with the cells the view and group give it, after `afterRowId`, before `beforeRowId`, or at the end. The id of the new row, or null when the host refused. */
  create: (groupKey: string, afterRowId?: string, beforeRowId?: string) => Promise<string | null>
  duplicate: (rowId: string) => void
  /** Copies each row after itself, as one history entry. */
  duplicateMany: (rowIds: readonly string[]) => Promise<void>
  trash: (rowIds: readonly string[]) => Promise<void>
  /** The id of the history entry the move made, or null when nothing was written. */
  move: (move: RowMove) => Promise<number | null>
}

const createdPart = (rows: readonly DatabaseRow[]): Part => ({
  kind: "rows-created",
  rows: rows.map((row) => ({ noteId: row.noteId, updatedAt: row.updatedAt, title: row.title })),
  batchIds: [],
})

export function useRowActions(
  databaseId: string,
  schema: DatabaseSchema | undefined,
  view: View | undefined,
  /** The view orders its rows by a sort, so a placed row would not stay where it was dropped. */
  sorted: boolean,
): RowActions | null {
  const t = useT()
  const client = useQueryClient()
  const offerUndo = useUndoDelete()
  const createRow = useCreateDatabaseRow().mutateAsync
  const duplicateRow = useDuplicateDatabaseRow().mutateAsync
  const trashRows = useTrashDatabaseRows().mutateAsync
  const setCells = useSetDatabaseCells().mutateAsync
  const moveRow = useMoveDatabaseRow().mutateAsync
  const editView = useEditDatabaseView(databaseId).mutateAsync

  return useMemo<RowActions | null>(() => {
    if (!schema || !view) return null
    return {
      create: async (groupKey, afterRowId, beforeRowId) => {
        const cells = newRowCells(view, schema, groupKey)
        const clear = newRowClear(view, schema, groupKey, cells)
        const recorder = beginEntry(databaseId, "Rows")
        try {
          const row = await createRow({
            databaseId,
            ...(afterRowId === undefined ? {} : { afterRowId }),
            ...(beforeRowId === undefined || afterRowId !== undefined ? {} : { beforeRowId }),
            ...(Object.keys(cells).length === 0 ? {} : { cells }),
            ...(clear.length === 0 ? {} : { clear }),
          })
          recorder.add(createdPart([row]))
          recorder.finish()
          return row.noteId
        } catch {
          recorder.cancel()
          return null
        }
      },
      duplicate: (noteId) => {
        const recorder = beginEntry(databaseId, "Rows")
        duplicateRow({ databaseId, noteId }).then(
          (row) => {
            recorder.add(createdPart([row]))
            recorder.finish()
          },
          () => recorder.cancel(),
        )
      },
      duplicateMany: async (noteIds) => {
        // The undo trashes them in one call, so no more than that call takes.
        if (noteIds.length > TRASH_CHUNK) {
          toast.warning(t("NotesEditor", "DatabaseRangeTooLarge"))
          return
        }
        const made: DatabaseRow[] = []
        const recorder = beginEntry(databaseId, "Rows")
        try {
          for (const noteId of noteIds) made.push(await duplicateRow({ databaseId, noteId }))
        } catch {
          // The app reports a failed write itself.
        }
        if (made.length > 0) recorder.add(createdPart(made))
        recorder.finish()
      },
      trash: async (noteIds) => {
        // One toast for the whole delete: the chunks' batch ids are joined, and an undo restores each.
        const entries: TrashActionDto["entries"] = []
        const batches: string[] = []
        let skippedCount = 0
        let failed = false
        const recorder = beginEntry(databaseId, "Rows")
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
          recorder.add({ kind: "rows-trashed", noteIds: entries.map((entry) => entry.itemId), batchIds: batches })
          recorder.finish()
          const toastId = offerUndo({ batchId: batches.join(","), entries, skippedCount }, () => void undoEntry(databaseId, recorder.entryId))
          if (toastId !== undefined) attachToast(databaseId, recorder.entryId, toastId)
        } else {
          recorder.cancel()
        }
        if (failed) {
          toast.warning(t("App", "MutationErrorTitle"))
          void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
        }
      },
      move: async ({ rowId, sourceGroupKey, place }) => {
        // Another group's value goes in with the move, for the group types a drop can set.
        const change = place.groupKey === sourceGroupKey ? null : groupCellChange(groupPropertyOf(view, schema), place.groupKey)
        if (place.groupKey !== sourceGroupKey && change === null) return null
        // Keeping the sort still changes the group of a row dropped in another one; within its group there is nothing to do.
        let unsort = false
        if (sorted) {
          const answer = await dialog.choose({
            title: t("NotesEditor", "DatabaseSortRemoveTitle"),
            message: t("NotesEditor", change ? "DatabaseSortRemoveGroupBody" : "DatabaseSortRemoveBody"),
            confirmLabel: t("NotesEditor", "DatabaseSortRemoveConfirm"),
            cancelLabel: change ? t("NotesEditor", "DatabaseSortKeep") : t("Common", "Cancel"),
          })
          // Closing the prompt without a button changes nothing.
          if (answer === null || (!answer && !change)) return null
          unsort = answer
        }
        const rows = client.getQueryData<DatabaseRow[]>(databaseRowsKey(databaseId))
        const at = rows?.findIndex((row) => row.noteId === rowId) ?? -1
        const above = at > 0 ? rows?.[at - 1]?.noteId : undefined
        const below = at >= 0 ? rows?.[at + 1]?.noteId : undefined
        // One neighbour is enough to put the row back, and fewer anchors means fewer ways for the undo to be refused.
        const back = at < 0 ? null : above !== undefined ? { afterRowId: above } : below !== undefined ? { beforeRowId: below } : {}
        // The neighbours came from the sorted order, which the rows' stored order need not follow: one of them anchors the row.
        const where = sorted
          ? place.afterRowId === undefined
            ? { beforeRowId: place.beforeRowId }
            : { afterRowId: place.afterRowId }
          : { afterRowId: place.afterRowId, beforeRowId: place.beforeRowId }
        // The cleared sorts, the value and the place are one entry, so one undo puts all of them back.
        const recorder = beginEntry(databaseId, "Move")
        try {
          if (unsort) await editView(intoEntry({ databaseId, viewId: view.id, clear: ["sorts"] }, recorder))
          if (change) {
            const answer = await setCells({ databaseId, noteId: rowId, ...change })
            const changes: CellChange[] = answer.previous.map((entry) => ({
              noteId: rowId,
              propertyId: entry.propertyId,
              before: normalizeCell(entry.value),
              after: normalizeCell(answer.row.values[entry.propertyId] ?? null),
            }))
            if (changes.length > 0) recorder.add({ kind: "cells", cells: changes, titles: [] })
          }
          if (!sorted || unsort) {
            const moved = await moveRow({ databaseId, noteId: rowId, ...where })
            if (back) recorder.add({ kind: "row-moved", noteId: rowId, back, forward: where, sortKey: moved.sortKey })
          }
        } catch {
          // Whatever was written before the failure stays recorded.
        }
        recorder.finish()
        return recorder.entryId
      },
    }
  }, [t, client, offerUndo, schema, view, sorted, databaseId, createRow, duplicateRow, trashRows, setCells, moveRow, editView])
}
