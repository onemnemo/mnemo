/** The writes the row controls make: add, duplicate, trash and move, each with the view and schema it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import {
  type DatabaseRow,
  databaseRowsKey,
  useCreateDatabaseRow,
  useDuplicateDatabaseRow,
  useEditDatabaseView,
  useMoveDatabaseRow,
  useSetDatabaseCells,
} from "../api"
import { normalizeCell } from "../batch"
import { beginEntry, type CellChange } from "../history"
import { intoEntry } from "../history-schema"
import type { DatabaseSchema, View } from "../model/schema"
import { createdPart, showWhileBusy, TRASH_CHUNK, useRowVerbs } from "../use-row-verbs"
import { groupPropertyOf } from "../view/engine"
import { newRowCells, newRowClear } from "../view/newRow"
import { groupCellChange, type RowMove } from "./row-drag"

export interface RowActions {
  /** Adds a row to the group with the cells the view and group give it, after `afterRowId`, before `beforeRowId`, or at the end. The new row with its history entry, or null when the host refused. */
  create: (groupKey: string, afterRowId?: string, beforeRowId?: string) => Promise<{ rowId: string; entryId: number } | null>
  duplicate: (rowId: string) => void
  /** Copies each row after itself, as one history entry. */
  duplicateMany: (rowIds: readonly string[]) => Promise<void>
  trash: (rowIds: readonly string[]) => Promise<void>
  /** The id of the history entry the move made, or null when nothing was written. */
  move: (move: RowMove) => Promise<number | null>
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
  const createRow = useCreateDatabaseRow().mutateAsync
  const duplicateRow = useDuplicateDatabaseRow().mutateAsync
  const verbs = useRowVerbs()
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
          return { rowId: row.noteId, entryId: recorder.entryId }
        } catch {
          recorder.cancel()
          return null
        }
      },
      duplicate: (noteId) => {
        void verbs.duplicate(databaseId, noteId)
      },
      duplicateMany: async (noteIds) => {
        // The undo trashes them in one call, so no more than that call takes.
        if (noteIds.length > TRASH_CHUNK) {
          toast.warning(t("NotesEditor", "DatabaseRangeTooLarge"))
          return
        }
        const made: DatabaseRow[] = []
        const recorder = beginEntry(databaseId, "Rows")
        const endBusy = noteIds.length > 1 ? showWhileBusy(t("NotesEditor", "DatabaseRowsDuplicating", { count: noteIds.length })) : undefined
        try {
          for (const noteId of noteIds) made.push(await duplicateRow({ databaseId, noteId }))
        } catch {
          // The app reports a failed write itself.
        }
        endBusy?.()
        if (made.length > 0) recorder.add(createdPart(made))
        recorder.finish()
      },
      trash: async (noteIds) => {
        await verbs.trash(databaseId, noteIds)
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
            if (back && rows) recorder.add({ kind: "row-moved", noteId: rowId, back, forward: where, fromKey: rows[at].sortKey, toKey: moved.sortKey })
          }
        } catch {
          // Whatever was written before the failure stays recorded.
        }
        recorder.finish()
        return recorder.entryId
      },
    }
  }, [t, client, verbs, schema, view, sorted, databaseId, createRow, duplicateRow, setCells, moveRow, editView])
}
