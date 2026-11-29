import { create } from "zustand"

// The deck id stays in edit mode so its keys can be invalidated before the card loads.
export type CardEditorTarget =
  | { kind: "add"; deckId: string }
  | { kind: "edit"; deckId: string; cardId: string }

interface CardEditorState {
  target: CardEditorTarget | null
  openAdd: (deckId: string) => void
  openEdit: (deckId: string, cardId: string) => void
  close: () => void
}

// The study and test screens open the same dialog.
export const useCardEditor = create<CardEditorState>((set) => ({
  target: null,
  openAdd: (deckId) => set({ target: { kind: "add", deckId } }),
  openEdit: (deckId, cardId) => set({ target: { kind: "edit", deckId, cardId } }),
  close: () => set({ target: null }),
}))
