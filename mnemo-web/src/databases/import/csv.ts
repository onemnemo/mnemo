/** What the two dialogs that import a CSV file share. */

import { onAppEvent } from "@/events/subscribers"

import { CSV_IMPORT_PROGRESS_EVENT, type CsvImportProgress } from "./api"

/** The name a database gets from its file. */
export function titleOfFile(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  return dot > 0 ? fileName.slice(0, dot) : fileName
}

/** The reasons a file is refused, for `describeError`. */
export function csvErrorCopy(t: (namespace: string, key: string) => string): Record<string, string> {
  return {
    csv_empty: t("NotesEditor", "DatabaseCsvErrorEmpty"),
    csv_too_wide: t("NotesEditor", "DatabaseCsvErrorTooWide"),
    csv_too_large: t("NotesEditor", "DatabaseCsvErrorTooLarge"),
  }
}

/** Calls back with the rows written by one import. Returns the unsubscribe. */
export function onCsvRowsWritten(uploadId: string, listener: (rows: { done: number; total: number }) => void): () => void {
  return onAppEvent(CSV_IMPORT_PROGRESS_EVENT, (event) => {
    const { importId, phase, done, total } = event.data as CsvImportProgress
    if (importId !== uploadId || phase !== "writing") return
    // The first step is the schema. The rows follow it.
    listener({ done: Math.max(0, Math.min(done, total) - 1), total: Math.max(0, total - 1) })
  })
}
