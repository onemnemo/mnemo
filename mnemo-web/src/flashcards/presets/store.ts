import { create } from "zustand"

export interface ReviewSettingsTarget {
  deckId: string | null
  deckName: string | null
}

interface ReviewSettingsState {
  target: ReviewSettingsTarget | null
  open: (deckId?: string | null, deckName?: string | null) => void
  close: () => void
}

// Its own store. The four screens that open it share no state.
export const useReviewSettings = create<ReviewSettingsState>((set) => ({
  target: null,
  open: (deckId = null, deckName = null) => set({ target: { deckId, deckName } }),
  close: () => set({ target: null }),
}))
