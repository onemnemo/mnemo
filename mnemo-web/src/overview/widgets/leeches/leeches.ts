import type { CardViewDto } from "@/api/types"
import { LEECH_LAPSES } from "@/flashcards/leeches"

export interface LeechRow {
  cardId: string
  deckId: string
  deckName: string
  front: string
  lapses: number
}

export function plainFront(front: string): string {
  return front.replace(/\{\{c\d+::(.*?)(?:::.*?)?\}\}/g, "$1")
}

export function rankLeeches(
  perDeck: readonly { deckId: string; deckName: string; cards: readonly CardViewDto[] }[],
  limit: number,
): LeechRow[] {
  const rows: LeechRow[] = []
  for (const deck of perDeck) {
    for (const view of deck.cards) {
      if (view.schedule.lapses < LEECH_LAPSES) continue
      rows.push({
        cardId: view.card.id,
        deckId: deck.deckId,
        deckName: deck.deckName,
        front: plainFront(view.card.front),
        lapses: view.schedule.lapses,
      })
    }
  }

  // Sorted here because each deck's pages are sorted only within that deck.
  return rows.sort((a, b) => b.lapses - a.lapses).slice(0, limit)
}
