/** The history of one database, wired to the host and the query caches. */

import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react"

import { ApiError } from "@/api/client"
import type { TrashDatabaseRowsDto } from "@/api/types"
import { createTranslate } from "@/i18n/translate"
import { useI18nStore } from "@/i18n/store"
import { toast } from "@/stores/toast"
import { restoreBatch, useTrashInvalidator } from "@/trash/api"

import {
  batchDatabaseCells,
  databaseRowsKey,
  fetchDatabaseRow,
  databaseListKey,
  invalidateDatabase,
  moveDatabaseRow,
  restoreDatabaseSchema,
  trashDatabaseRows,
  writeBatchOutcome,
  writeMovedRow,
  writeDatabaseIfNewer,
} from "./api"
import { normalizeCell } from "./batch"
import { EMPTY_SNAPSHOT, getSnapshot, redo, setHistoryApi, subscribeHistory, undo, type CreatedRow, type HistoryApi } from "./history"
import type { DatabaseRow } from "./api"
import { encodeCell } from "./model/cell"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNoteLibrary } from "@/notes/api"

const t = () => createTranslate(useI18nStore.getState().bundle)

function labelText(label: string): string {
  return t()("NotesEditor", `DatabaseHistoryLabel${label}`)
}

let installedFor: QueryClient | null = null
let invalidateTrash: () => void = () => undefined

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
      invalidateLibrary(client)
      void invalidateNoteLibrary(client)
      void client.invalidateQueries({ queryKey: databaseListKey })
      await invalidateDatabase(client, databaseId)
      invalidateTrash()
      return answer
    },
    async restoreBatch(batchId) {
      const result = await restoreBatch(batchId)
      invalidateTrash()
      invalidateLibrary(client)
      void invalidateNoteLibrary(client)
      return result
    },
    async restoreSchema(databaseId, changes) {
      const answer = await restoreDatabaseSchema(databaseId, changes)
      writeDatabaseIfNewer(client, answer.database)
      void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
      return answer
    },
    moveRow: async (databaseId, noteId, place) => {
      const row = await moveDatabaseRow(databaseId, noteId, place)
      writeMovedRow(client, databaseId, row)
      return row
    },
    async sortKeyOf(databaseId, noteId) {
      const cached = client.getQueryData<DatabaseRow[]>(databaseRowsKey(databaseId))
      if (cached) return cached.find((row) => row.noteId === noteId)?.sortKey ?? null
      try {
        const row = await fetchDatabaseRow(databaseId, noteId)
        return row.held ? null : row.sortKey
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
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
  /** Undoes the newest entry, or the one named. True when something was put back. */
  undo: (entryId?: number) => Promise<boolean>
  redo: () => Promise<boolean>
}

/** The history every view of the database in this window shares. */
export function useDatabaseHistory(databaseId: string): DatabaseHistory {
  const client = useQueryClient()
  const invalidate = useTrashInvalidator()
  const latest = useRef(invalidate)
  latest.current = invalidate
  useEffect(() => {
    invalidateTrash = () => latest.current()
    if (installedFor !== client) {
      installedFor = client
      setHistoryApi(makeApi(client))
    }
  }, [client])

  const snapshot = useSyncExternalStore(subscribeHistory, () => getSnapshot(databaseId), () => EMPTY_SNAPSHOT)
  const undoIt = useCallback((entryId?: number) => undo(databaseId, entryId), [databaseId])
  const redoIt = useCallback(() => redo(databaseId), [databaseId])
  return useMemo(
    () => ({ canUndo: snapshot.canUndo, canRedo: snapshot.canRedo, undo: undoIt, redo: redoIt }),
    [snapshot.canUndo, snapshot.canRedo, undoIt, redoIt],
  )
}
