/** What each database on a note shows, so a PDF prints the rows and columns of the view that is open. */

import type { QueryClient } from "@tanstack/react-query"

import { databaseQueryOptions, databaseRowsQueryOptions } from "../api"
import { decodeSchema, orderedViews } from "../model/schema"
import { readOpenView } from "../table/open-view"
import { viewExport } from "./export-csv"

export interface PdfDatabaseView {
  readonly rowIds: readonly string[]
  readonly propertyIds: readonly string[]
}

/** The ids of the databases the blocks name, nested blocks included, each once. */
export function databaseIdsOf(blocks: readonly unknown[] | null | undefined): string[] {
  const ids = new Set<string>()
  const visit = (list: readonly unknown[] | null | undefined) => {
    for (const block of list ?? []) {
      if (typeof block !== "object" || block === null) continue
      const { type, payload, children } = block as { type?: unknown; payload?: unknown; children?: unknown }
      const databaseId = (payload as { databaseId?: unknown } | null | undefined)?.databaseId
      if (type === "Database" && typeof databaseId === "string" && databaseId !== "") ids.add(databaseId)
      if (Array.isArray(children)) visit(children)
    }
  }
  visit(blocks)
  return [...ids]
}

/**
 * The rows and columns of the view open in each database, in the order it shows them. A database that
 * cannot be read is left out, so the host prints it as it is stored.
 */
export async function pdfDatabaseViews(
  client: QueryClient,
  databaseIds: readonly string[],
  language: string,
): Promise<Record<string, PdfDatabaseView>> {
  const views: Record<string, PdfDatabaseView> = {}
  await Promise.all(
    databaseIds.map(async (id) => {
      try {
        const [dto, rows] = await Promise.all([
          client.fetchQuery(databaseQueryOptions(id)),
          client.fetchQuery(databaseRowsQueryOptions(id)),
        ])
        const schema = decodeSchema(dto)
        const ordered = orderedViews(schema)
        const view = ordered.find((candidate) => candidate.id === readOpenView(id)) ?? ordered[0]
        if (!view) return
        const shown = viewExport({ schema, view, rows, language })
        views[id] = { rowIds: shown.rows.map((row) => row.noteId), propertyIds: shown.properties.map((property) => property.id) }
      } catch {
        // Left out: the host prints this database in stored order.
      }
    }),
  )
  return views
}
