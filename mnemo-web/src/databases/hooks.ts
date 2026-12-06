/** What a database screen reads: the decoded schema, the rows with pending edits on top, and a view's result. */

import { useQuery } from "@tanstack/react-query"
import { useMemo, useSyncExternalStore } from "react"

import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"

import { databaseQueryOptions, useDatabaseRowsQuery } from "./api"
import { decodeSchema, viewById, type DatabaseSchema, type View } from "./model/schema"
import { applyPending, getPending, subscribePending } from "./rows-overlay"
import { runView, type ViewResult } from "./view/engine"

/** The columns and views of a database. Decoding runs when the record changes, not on every render. */
export function useDatabaseSchema(id: string | undefined) {
  return useQuery({ ...databaseQueryOptions(id), select: decodeSchema })
}

/** The rows in order with pending cell edits applied. `rows` is the same array until a row or an edit changes. */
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
  /** Undefined while loading, or when the database has no readable view with this id. */
  view: View | undefined
  result: ViewResult | undefined
}

/** One view of a database, run over the rows the screen shows. */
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

  // A failed second read keeps what the first one gave, so the view and any open editor in it stay.
  const status = schema && rows ? "success" : schemaQuery.status === "error" || rowsStatus === "error" ? "error" : "pending"
  return { status, schema, view, result }
}
