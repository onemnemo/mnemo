import { create } from "zustand"

export interface MindmapTransferScope {
  label: string
  mapIds: string[]
  folderIds?: string[]
}

export interface MindmapImportDestination {
  folderId: string
  label: string
}

export interface MindmapTransferTarget {
  direction: "import" | "export" | "both"
  scope: MindmapTransferScope | null
  destination?: MindmapImportDestination | null
  dropped?: readonly File[]
}

interface MindmapTransferState {
  target: MindmapTransferTarget | null
  open: (target: MindmapTransferTarget) => void
  close: () => void
}

// A store because the entry points sit far apart.
export const useMindmapTransfer = create<MindmapTransferState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))
