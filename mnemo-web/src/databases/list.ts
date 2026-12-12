import { queryOptions } from "@tanstack/react-query"

import { apiFetch, type ApiError } from "@/api/client"
import type { DatabaseListItemDto } from "@/api/types"

// Apart from api.ts, which the notes data layer cannot import without a cycle.
export const databasesKey = ["databases"] as const
/** The list of every database. It sits under {@link databasesKey}, apart from any one database's key. */
export const databaseListKey = [...databasesKey, "list"] as const

/** Every database, newest edit first, without its properties or views. */
export function fetchDatabases(): Promise<DatabaseListItemDto[]> {
  return apiFetch<DatabaseListItemDto[]>("/databases")
}

export function databaseListQueryOptions() {
  return queryOptions<DatabaseListItemDto[], ApiError>({
    queryKey: databaseListKey,
    queryFn: fetchDatabases,
  })
}
