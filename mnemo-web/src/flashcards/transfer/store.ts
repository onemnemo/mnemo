import { create } from "zustand"

export interface TransferScope {
  label: string
  deckIds: string[]
  folderIds?: string[]
  /** Both scopes send the same ids. This flag alone decides backup or export. */
  wholeCollection?: boolean
}

export interface ImportDestination {
  folderId: string
  label: string
}

export interface TransferTarget {
  direction: "import" | "export" | "both"
  scope: TransferScope | null
  destination?: ImportDestination | null
  dropped?: readonly File[]
}

interface TransferState {
  target: TransferTarget | null
  open: (target: TransferTarget) => void
  close: () => void
}

/** A store because the two entry points sit far apart. A menu cannot own a dialog. */
export const useTransfer = create<TransferState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))
