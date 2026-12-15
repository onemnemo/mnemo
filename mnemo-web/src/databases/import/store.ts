import { create } from "zustand"

import { toast } from "@/stores/toast"

export interface CsvImportTarget {
  /** Null means the top level of the notes. */
  folderId: string | null
}

interface CsvImportState {
  target: CsvImportTarget | null
  open: (target: CsvImportTarget) => void
  close: () => void
}

/** A store because the toast that opens the dialog is gone before the dialog closes. */
export const useCsvImport = create<CsvImportState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))

export function openCsvImport(folderId: string | null = null): void {
  useCsvImport.getState().open({ folderId })
}

/**
 * Warns that a paste would add over 1,000 rows and offers CSV import into `folderId`. CSV import has no row
 * limit. The import dialog explains why it is refused while sync is on.
 */
export function warnPasteTooManyRows(t: (ns: string, key: string) => string, folderId: string | null = null): void {
  toast.warning(t("NotesEditor", "DatabasePasteTooManyRowsImport"), {
    primary: { label: t("NotesEditor", "DatabaseCsvImportAction"), onClick: () => openCsvImport(folderId), dismissAfter: true },
  })
}
