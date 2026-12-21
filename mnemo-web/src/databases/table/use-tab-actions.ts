/** What the menu of a view tab writes. Each call names its view, which need not be the open one. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { invalidateDatabase, useDeleteDatabaseView, useDuplicateDatabaseView, useEditDatabaseView, useMoveDatabaseView } from "../api"
import { decodeSchema, orderedViews, viewById, type DatabaseSchema } from "../model/schema"
import { patchCachedView } from "./view-cache"

export interface TabActions {
  /** A blank name is not stored. */
  rename: (viewId: string, name: string) => void
  /** The id of the copy the host made, or null when it did not. */
  duplicate: (viewId: string) => Promise<string | null>
  /** Puts the view right after another, or first when `afterViewId` is null. False when the host did not. */
  move: (viewId: string, afterViewId: string | null) => Promise<boolean>
  remove: (viewId: string) => void
}

/** Null while the database cannot be edited. */
export function useTabActions(databaseId: string, schema: DatabaseSchema | undefined, editable: boolean): TabActions | null {
  const client = useQueryClient()
  const editView = useEditDatabaseView(databaseId).mutate
  const duplicate = useDuplicateDatabaseView(databaseId).mutateAsync
  const move = useMoveDatabaseView(databaseId).mutateAsync
  const remove = useDeleteDatabaseView(databaseId).mutate

  return useMemo<TabActions | null>(() => {
    if (!editable || !schema) return null
    const onError = () => void invalidateDatabase(client, databaseId)
    return {
      rename: (viewId, name) => {
        const next = name.trim()
        if (next === "" || next === (viewById(schema, viewId)?.name ?? "")) return
        patchCachedView(client, databaseId, viewId, (json) => ({ ...json, name: next }))
        editView({ databaseId, viewId, set: { name: next } }, { onError })
      },
      duplicate: async (viewId) => {
        const before = new Set(orderedViews(schema).map((existing) => existing.id))
        try {
          const database = await duplicate({ databaseId, viewId })
          return orderedViews(decodeSchema(database)).find((copy) => !before.has(copy.id))?.id ?? null
        } catch {
          onError()
          return null
        }
      },
      move: async (viewId, afterViewId) => {
        try {
          await move({ databaseId, viewId, afterViewId })
          return true
        } catch {
          onError()
          return false
        }
      },
      remove: (viewId) => remove({ databaseId, viewId }, { onError }),
    }
  }, [client, databaseId, schema, editable, editView, duplicate, move, remove])
}
