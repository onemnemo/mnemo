/** One row of a database on its own, for the row's page. It does not read the other rows. */

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useSyncExternalStore } from "react"

import { ApiError } from "@/api/client"

import { databaseRowQueryOptions, databaseRowsKey, invalidateDatabase, type DatabaseRow } from "../api"
import { useDatabaseSchema } from "../hooks"
import type { DatabaseSchema } from "../model/schema"
import { applyPending, getPending, subscribePending } from "../rows-overlay"

export type RowState =
  | { readonly status: "loading" }
  /** The database is gone, or the note is not a row of it any more. */
  | { readonly status: "missing"; readonly what: "database" | "row" }
  | { readonly status: "error"; readonly retry: () => void }
  | { readonly status: "ready"; readonly row: DatabaseRow; readonly schema: DatabaseSchema }

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

export function useRow(databaseId: string, noteId: string): RowState {
  const client = useQueryClient()
  const schema = useDatabaseSchema(databaseId)
  const rowsKey = databaseRowsKey(databaseId)
  const query = useQuery({
    ...databaseRowQueryOptions(databaseId, noteId),
    // The row a view has already loaded shows at once, and its own read follows.
    initialData: () => client.getQueryData<DatabaseRow[]>(rowsKey)?.find((row) => row.noteId === noteId),
    initialDataUpdatedAt: () => client.getQueryState(rowsKey)?.dataUpdatedAt,
  })
  const pending = useSyncExternalStore(subscribePending, () => getPending(databaseId))
  const row = useMemo(() => (query.data ? applyPending([query.data], pending)[0] : undefined), [query.data, pending])

  if (isMissing(schema.error)) return { status: "missing", what: "database" }
  if (isMissing(query.error)) return { status: "missing", what: "row" }
  // A read that failed over data already shown keeps showing it.
  if (row && schema.data) return { status: "ready", row, schema: schema.data }
  if (schema.isError || query.isError) return { status: "error", retry: () => void invalidateDatabase(client, databaseId) }
  return { status: "loading" }
}
