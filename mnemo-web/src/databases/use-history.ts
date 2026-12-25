import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"

import type { TrashDatabaseRowsDto } from "@/api/types"
import { onShutdown } from "@/app/shutdown"
import { createTranslate } from "@/i18n/translate"
import { useI18nStore } from "@/i18n/store"
import { toast } from "@/stores/toast"
import { invalidateTrash, restoreBatch } from "@/trash/api"

import {
  batchDatabaseCells,
  databaseRowsKey,
  invalidateDatabase,
  invalidateRows,
  restoreRowPlace,
  restoreDatabaseSchema,
  trashDatabaseRows,
  writeBatchOutcome,
  writeMovedRow,
  writeDatabaseIfNewer,
} from "./api"
import { normalizeCell } from "./batch"
import { EMPTY_SNAPSHOT, getSnapshot, historyIdle, redo, setHistoryApi, subscribeHistory, undo, type CreatedRow, type HistoryApi } from "./history"
import { encodeCell } from "./model/cell"
import { finishMove, startMove } from "./rows-cache"

const t = () => createTranslate(useI18nStore.getState().bundle)

function labelText(label: string): string {
  return t()("NotesEditor", `DatabaseHistoryLabel${label}`)
}

// Undo and redo are not mutations. Closing the window has to wait for them here.
onShutdown(historyIdle)

let installedFor: QueryClient | null = null

function rowsToExpect(rows: Readonly<Record<string, CreatedRow>>): NonNullable<TrashDatabaseRowsDto["expect"]> {
  const cells = (values: CreatedRow["values"]) =>
    Object.fromEntries(
      Object.entries(values).flatMap(([propertyId, cell]) => {
        const normal = normalizeCell(cell)
        return normal ? [[propertyId, encodeCell(normal)]] : []
      }),
    )
  return Object.fromEntries(Object.entries(rows).map(([noteId, { title, values }]) => [noteId, { title, values: cells(values) }]))
}

function makeApi(client: QueryClient): HistoryApi {
  return {
    async batch(databaseId, request) {
      const outcome = await batchDatabaseCells(databaseId, request)
      await writeBatchOutcome(client, databaseId, outcome)
      return outcome
    },
    async trash(databaseId, noteIds, expect) {
      const answer = await trashDatabaseRows(databaseId, noteIds, expect && rowsToExpect(expect))
      invalidateTrash(client)
      await invalidateDatabase(client, databaseId)
      return answer
    },
    async restoreBatch(batchId) {
      const result = await restoreBatch(batchId)
      invalidateTrash(client)
      return result
    },
    async restoreSchema(databaseId, changes) {
      const answer = await restoreDatabaseSchema(databaseId, changes)
      writeDatabaseIfNewer(client, answer.database)
      void invalidateRows(client, databaseId)
      return answer
    },
    async restorePlace(databaseId, noteId, viewId, expect, set) {
      // Count this as a move. Its response is ignored if the row is moved again.
      const number = startMove(databaseId, noteId, viewId)
      try {
        const { row } = await restoreRowPlace(databaseId, noteId, viewId, expect, set)
        if (finishMove(databaseId, noteId, viewId, number)) writeMovedRow(client, databaseId, row, viewId)
      } catch (error) {
        finishMove(databaseId, noteId, viewId, number)
        void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
        throw error
      }
    },
    dismiss: (toastId) => toast.dismiss(toastId),
    busy: (direction) => toast.progress(t()("NotesEditor", direction === "undo" ? "DatabaseUndoing" : "DatabaseRedoing")),
    say(message, label) {
      const translate = t()
      const text = labelText(label)
      switch (message) {
        case "partial":
          toast.warning(translate("NotesEditor", "DatabaseUndoPartial"))
          break
        case "nothing":
          toast.warning(translate("NotesEditor", "DatabaseUndoNothing", { 0: text }))
          break
        case "failed":
          toast.warning(translate("App", "MutationErrorTitle"))
          break
        case "incomplete":
          toast.warning(translate("Trash", "UndoIncomplete"))
          break
      }
    },
  }
}

export interface DatabaseHistory {
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Undoes the given entry or else the newest one. True if something was restored. */
  undo: (entryId?: number) => Promise<boolean>
  redo: () => Promise<boolean>
}

/** Gives the history its calls. Every hook that records entries needs this because an undo can run before a view is open. */
export function useHistoryApi(): void {
  const client = useQueryClient()
  useEffect(() => {
    if (installedFor === client) return
    installedFor = client
    setHistoryApi(makeApi(client))
  }, [client])
}

/** Shared by every view of the database in this window. */
export function useDatabaseHistory(databaseId: string): DatabaseHistory {
  useHistoryApi()

  const snapshot = useSyncExternalStore(subscribeHistory, () => getSnapshot(databaseId), () => EMPTY_SNAPSHOT)
  const undoIt = useCallback((entryId?: number) => undo(databaseId, entryId), [databaseId])
  const redoIt = useCallback(() => redo(databaseId), [databaseId])
  return useMemo(
    () => ({ canUndo: snapshot.canUndo, canRedo: snapshot.canRedo, undo: undoIt, redo: redoIt }),
    [snapshot.canUndo, snapshot.canRedo, undoIt, redoIt],
  )
}
