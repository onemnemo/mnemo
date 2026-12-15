/** Saves the rows of a view as a CSV file: the view's filters, sorts and visible properties, with no search. */

import { describeError } from "@/api/error-copy"
import { announceExport, exportFileName, exportSaveOptions, saveExport } from "@/api/export-file"
import { intlLocale } from "@/i18n/intl-locale"
import type { TranslateFn } from "@/i18n/types"
import { toast } from "@/stores/toast"

import type { DatabaseRow } from "../api"
import { liveProperties, visiblePropertiesOf, type DatabaseSchema, type Property, type View } from "../model/schema"
import { propertyLabel } from "../table/column-edits"
import { runView } from "../view/engine"
import { exportedProperties, formatCsv, viewTable } from "./csv"

export interface CsvExportInput {
  readonly schema: DatabaseSchema
  readonly view: View
  readonly rows: readonly DatabaseRow[]
  /** The name of the file without its extension: the database's title, or its page's. */
  readonly title: string
  readonly language: string
}

/**
 * The properties and rows a view exports: its visible properties with the title first, and its rows in the
 * order it shows them, with the view's filters and sorts and no search. A collapsed group is only folded on
 * screen, so its rows stay. A board leaves out the columns it hides. A row in several groups is exported once.
 */
export function viewExport(input: Pick<CsvExportInput, "schema" | "view" | "rows" | "language">): {
  readonly properties: readonly Property[]
  readonly rows: readonly DatabaseRow[]
} {
  const result = runView({
    schema: input.schema,
    view: input.view,
    rows: input.rows,
    search: "",
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: intlLocale(input.language),
    hideEmptyDefault: true,
  })
  const properties = exportedProperties(visiblePropertiesOf(input.view, input.schema), liveProperties(input.schema))
  const hidden = new Set(input.view.layout === "board" ? (input.view.group?.hidden ?? []) : [])
  const rows = [...new Set(result.groups.filter((group) => !hidden.has(group.key)).flatMap((group) => group.rows))]
  return { properties, rows }
}

/** The CSV text of a view, as `viewExport` picks it. */
export function viewCsv(input: CsvExportInput, t: TranslateFn): string {
  const { properties, rows } = viewExport(input)
  return formatCsv(viewTable(properties, rows, (property) => propertyLabel(property, t)))
}

export async function exportViewCsv(input: CsvExportInput, t: TranslateFn): Promise<void> {
  try {
    const blob = new Blob([viewCsv(input, t)], { type: "text/csv;charset=utf-8" })
    const outcome = await saveExport(blob, {
      ...exportSaveOptions((key) => t("Common", key)),
      fileName: exportFileName(input.title, t("NotesEditor", "DatabaseCsvFileName"), ".csv"),
    })
    announceExport(outcome, { title: t("Common", "ExportCompleteTitle"), downloaded: t("Common", "TransferExportFinished") })
  } catch (error) {
    toast.warning(t("Common", "ExportFailedTitle"), { description: describeError(t, error) })
  }
}
