/** Helpers the view and column actions share for editing the cached database before the host answers. */

import type { QueryClient } from "@tanstack/react-query"

import type { DatabaseDto, EditDatabaseViewDto } from "@/api/types"

import { databaseKey } from "../api"

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Edits one view in the cached database, so the next edit starts from it and the screen does not show the old state while the host answers. */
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

/** Sets fields of a view at once in the cached database and then on the host. */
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
