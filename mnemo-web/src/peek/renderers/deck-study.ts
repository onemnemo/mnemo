import { create } from "zustand"

export const useDeckStudy = create<{ deckId: string | null }>(() => ({ deckId: null }))

export function setPeekStudy(deckId: string | null): void {
  useDeckStudy.setState({ deckId })
}
