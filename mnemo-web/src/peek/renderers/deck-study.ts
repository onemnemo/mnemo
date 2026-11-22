import { create } from "zustand"

/** The deck whose study session is running in the peek, which Open full needs to know about. */
export const useDeckStudy = create<{ deckId: string | null }>(() => ({ deckId: null }))

export function setPeekStudy(deckId: string | null): void {
  useDeckStudy.setState({ deckId })
}
