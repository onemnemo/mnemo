/** What a database screen reads: the decoded schema, the rows with pending edits on top, and a view's result. */

import { useQuery } from "@tanstack/react-query"
import { useMemo, useSyncExternalStore } from "react"

import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"

import { databaseQueryOptions, useDatabaseRowsQuery } from "./api"
import { decodeSchema, viewById, type DatabaseSchema, type View } from "./model/schema"
import { applyPending, getPending, subscribePending } from "./rows-overlay"
import { runView, type ViewResult } from "./view/engine"

/** Only decodes again when the record changes. */
export function useDatabaseSchema(id: string | undefined) {
  return useQuery({ ...databaseQueryOptions(id), select: decodeSchema })
}

/** Rows with pending cell edits applied. The array stays the same until a row or edit changes. */
export function useDatabaseRows(id: string | undefined) {
  const query = useDatabaseRowsQuery(id)
  const pending = useSyncExternalStore(subscribePending, () => getPending(id))
  const rows = useMemo(() => (query.data ? applyPending(query.data, pending) : undefined), [query.data, pending])
  return { status: query.status, error: query.error, rows }
}

export interface DatabaseViewOptions {
  /** Not saved with the view. */
  search: string
  /** Property id to calculation id. */
  calcs?: Readonly<Record<string, string>>
  hideEmptyDefault: boolean
}

export interface DatabaseViewState {
  status: "pending" | "error" | "success"
  schema: DatabaseSchema | undefined
  /** Undefined while loading or if there is no readable view with this id. */
  view: View | undefined
  result: ViewResult | undefined
}

export function useDatabaseView(id: string | undefined, viewId: string | undefined, options: DatabaseViewOptions): DatabaseViewState {
  const schemaQuery = useDatabaseSchema(id)
  const { status: rowsStatus, rows } = useDatabaseRows(id)
  const language = useI18nStore((state) => state.language)

  const schema = schemaQuery.data
  const view = useMemo(() => (schema && viewId ? viewById(schema, viewId) : undefined), [schema, viewId])
  const { search, calcs, hideEmptyDefault } = options

  const result = useMemo(() => {
    if (!schema || !view || !rows) return undefined
    return runView({
      schema,
      view,
      rows,
      search,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: intlLocale(language),
      calcs,
      hideEmptyDefault,
    })
  }, [schema, view, rows, search, calcs, hideEmptyDefault, language])

  // Keep the first result if a refetch fails. This keeps the view and any open editor mounted.
  const status = schema && rows ? "success" : schemaQuery.status === "error" || rowsStatus === "error" ? "error" : "pending"
  return { status, schema, view, result }
}
