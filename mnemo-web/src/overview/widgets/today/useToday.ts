import { useCallback, useMemo } from "react"

import type { DeckSummaryDto, DueCountsDto } from "@/api/types"
import { useAggregateDueQuery, useDecksQuery } from "@/flashcards/api"

const DECK_ROWS = 6

// Nine seconds a card is the scheduler's own pacing.
export function estimateMinutes(cards: number): number {
  return Math.max(1, Math.round((cards * 9) / 60))
}

export interface TodayDeck {
  id: string
  name: string
  icon: string | null
  waiting: number
}

export interface TodayData {
  state: "loading" | "error" | "ready"
  counts: DueCountsDto
  // Zero means no deck holds a card yet.
  cards: number
  decks: TodayDeck[]
  retry: () => void
}

const NOTHING: DueCountsDto = { new: 0, learning: 0, due: 0, total: 0 }

export function countCards(decks: readonly DeckSummaryDto[]): number {
  return decks.reduce((sum, deck) => sum + deck.totalCards, 0)
}

export function rankDecksByWork(decks: readonly DeckSummaryDto[], limit = DECK_ROWS): TodayDeck[] {
  return decks
    .map((deck) => ({
      id: deck.id,
      name: deck.name,
      icon: deck.icon,
      waiting: deck.dueCounts.new + deck.dueCounts.learning + deck.dueCounts.due,
    }))
    .filter((deck) => deck.waiting > 0)
    // Ties keep the library's own order. That is the order the user arranged their decks in.
    .sort((a, b) => b.waiting - a.waiting)
    .slice(0, limit)
}

// Summing the deck list would overcount because the cap applies per deck.
export function useToday(): TodayData {
  const due = useAggregateDueQuery()
  const decks = useDecksQuery()

  const refetchDue = due.refetch
  const refetchDecks = decks.refetch
  const retry = useCallback(() => {
    void refetchDue()
    void refetchDecks()
  }, [refetchDue, refetchDecks])

  const deckList = decks.data
  const ranked = useMemo(() => (deckList === undefined ? [] : rankDecksByWork(deckList)), [deckList])

  return {
    state: due.isError || decks.isError ? "error" : due.isPending || decks.isPending ? "loading" : "ready",
    counts: due.data ?? NOTHING,
    cards: countCards(deckList ?? []),
    decks: ranked,
    retry,
  }
}
