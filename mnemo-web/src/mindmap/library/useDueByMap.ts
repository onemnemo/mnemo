import { useMemo } from "react"

import { useDecksQuery } from "@/flashcards/api"

import type { MindmapLibraryEntry } from "../model/document"

export function useDueByMap(entries: readonly MindmapLibraryEntry[]): Map<string, number> {
  const decks = useDecksQuery()

  return useMemo(() => {
    const dueByDeck = new Map((decks.data ?? []).map((deck) => [deck.id, deck.dueCounts.total]))
    const byMap = new Map<string, number>()
    for (const entry of entries) {
      let due = 0
      for (const deckId of entry.linkedDeckIds ?? []) {
        due += dueByDeck.get(deckId) ?? 0
      }
      if (due > 0) {
        byMap.set(entry.document.id, due)
      }
    }
    return byMap
  }, [entries, decks.data])
}
