import { create } from "zustand"

export interface NoteTransferScope {
  label: string
  noteIds: string[]
  folderIds?: string[]
  fileName?: string
}

export interface NoteImportDestination {
  folderId: string
  label: string
}

export interface NoteTransferTarget {
  direction: "import" | "export" | "both"
  scope: NoteTransferScope | null
  destination?: NoteImportDestination | null
}

interface NoteTransferState {
  target: NoteTransferTarget | null
  open: (target: NoteTransferTarget) => void
  close: () => void
}

/** A store because the entry points sit far apart and a menu item cannot own a dialog that outlives it. */
export const useNoteTransfer = create<NoteTransferState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))
