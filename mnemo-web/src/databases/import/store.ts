import { create } from "zustand"

import { toast } from "@/stores/toast"

export interface CsvImportTarget {
  /** The folder the new database goes in, or null for the top of the notes. */
  folderId: string | null
}

interface CsvImportState {
  target: CsvImportTarget | null
  open: (target: CsvImportTarget) => void
  close: () => void
}

/** A store because the entry points (a menu, a toast, the import dialog) cannot own a dialog that outlives them. */
export const useCsvImport = create<CsvImportState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))

export function openCsvImport(folderId: string | null = null): void {
  useCsvImport.getState().open({ folderId })
}

/**
 * Says a paste was refused for adding more than 1,000 rows. With developer mode on it offers the CSV
 * import, which has no row limit, into `folderId`. Otherwise it only states the limit.
 */
export function warnPasteTooManyRows(
  t: (ns: string, key: string) => string,
  creationAllowed: boolean,
  folderId: string | null = null,
): void {
  if (!creationAllowed) {
    toast.warning(t("NotesEditor", "DatabasePasteTooManyRowsLimit"))
    return
  }
  toast.warning(t("NotesEditor", "DatabasePasteTooManyRowsImport"), {
    primary: { label: t("NotesEditor", "DatabaseCsvImportAction"), onClick: () => openCsvImport(folderId), dismissAfter: true },
  })
}
