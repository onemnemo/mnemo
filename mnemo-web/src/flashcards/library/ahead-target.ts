import type { DeckForecastDto, DeckSummaryDto } from "@/api/types"

import { aheadCounts } from "../deck/study-menu"

export interface AheadChoice {
  deckId: string
  deckName: string
  count: number
}

export interface AheadTargets {
  three: AheadChoice | null
  seven: AheadChoice | null
}

/** Per window, the deck with the most cards coming due. A session belongs to one deck, so the two windows may name different ones. */
export function bestAheadDecks(
  forecasts: readonly DeckForecastDto[] | undefined,
  decks: readonly DeckSummaryDto[] | undefined,
): AheadTargets {
  const targets: AheadTargets = { three: null, seven: null }
  if (!forecasts || !decks) return targets
  for (const forecast of forecasts) {
    const deck = decks.find((candidate) => candidate.id === forecast.deckId)
    if (!deck) continue
    const { ahead3, ahead7 } = aheadCounts(forecast.days)
    if (ahead3 && ahead3 > (targets.three?.count ?? 0)) targets.three = { deckId: deck.id, deckName: deck.name, count: ahead3 }
    if (ahead7 && ahead7 > (targets.seven?.count ?? 0)) targets.seven = { deckId: deck.id, deckName: deck.name, count: ahead7 }
  }
  return targets
}
