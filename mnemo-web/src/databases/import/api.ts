import { apiFetch, apiSend } from "@/api/client"

export interface CsvColumn {
  name: string
  type: string
}

export interface CsvUpload {
  uploadId: string
  fileName: string
  rowCount: number
  columns: CsvColumn[]
  warnings: string[]
}

export interface CsvImported {
  databaseId: string
  hostNoteId: string
  rowCount: number
  warnings: string[]
}

/** Sent while an import runs. `reading` comes once before the rows are written. */
export interface CsvImportProgress {
  importId: string
  phase: "reading" | "writing"
  done: number
  total: number
}

export const CSV_IMPORT_PROGRESS_EVENT = "database-import-progress"

/** Reads the file on the host and answers with its columns, so nothing is made yet. */
export function uploadCsv(file: File): Promise<CsvUpload> {
  const form = new FormData()
  form.append("file", file)
  return apiFetch<CsvUpload>("/databases/import/csv/uploads", { method: "POST", body: form })
}

export function importCsv(body: { uploadId: string; folderId: string | null; title: string }): Promise<CsvImported> {
  return apiFetch<CsvImported>("/databases/import/csv", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

/** Stops an import that is running, or drops an upload that was never imported. Failures are ignored because staged files are swept on a timer. */
export function cancelCsvImport(uploadId: string): Promise<void> {
  return apiSend(`/databases/import/csv/${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => {})
}
