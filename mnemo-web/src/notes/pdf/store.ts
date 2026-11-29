import { create } from "zustand"

export interface NotePdfTarget {
  noteId: string
  title: string
}

interface NotePdfState {
  target: NotePdfTarget | null
  open: (target: NotePdfTarget) => void
  close: () => void
}

// A store since the entry points sit far apart.
export const useNotePdf = create<NotePdfState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))
