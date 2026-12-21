/** Updates the cached database before the host responds. */

import type { QueryClient } from "@tanstack/react-query"

import type { DatabaseDto, EditDatabaseViewDto } from "@/api/types"

import { databaseKey } from "../api"

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Updates the cache right away. The next edit builds on it. */
export function patchCachedView(
  client: QueryClient,
  databaseId: string,
  viewId: string,
  apply: (json: Record<string, unknown>) => Record<string, unknown>,
) {
  client.setQueryData<DatabaseDto>(databaseKey(databaseId), (cached) =>
    cached && Array.isArray(cached.views)
      ? { ...cached, views: cached.views.map((json: unknown) => (isRecord(json) && json.id === viewId ? apply(json) : json)) }
      : cached,
  )
}

export type ViewFields = NonNullable<EditDatabaseViewDto["set"]>

/** Updates the cache first and then the host. */
export function writeViewFields(
  client: QueryClient,
  editView: (args: { databaseId: string; viewId: string; set: ViewFields }) => void,
  databaseId: string,
  viewId: string,
  set: ViewFields,
) {
  patchCachedView(client, databaseId, viewId, (json) => ({ ...json, ...set }))
  editView({ databaseId, viewId, set })
}
