import { queryOptions } from "@tanstack/react-query"

import { apiFetch, type ApiError } from "@/api/client"
import type { DatabaseListItemDto } from "@/api/types"

// Separate from api.ts because the notes data layer cannot import that without a cycle.
export const databasesKey = ["databases"] as const
export const databaseListKey = [...databasesKey, "list"] as const

/** Newest edit first, without properties or views. */
export function fetchDatabases(): Promise<DatabaseListItemDto[]> {
  return apiFetch<DatabaseListItemDto[]>("/databases")
}

export function databaseListQueryOptions() {
  return queryOptions<DatabaseListItemDto[], ApiError>({
    queryKey: databaseListKey,
    queryFn: fetchDatabases,
  })
}
