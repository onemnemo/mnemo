import type { DeckForecastDto, DeckSummaryDto } from "@/api/types"

import { aheadCounts } from "../deck/study-menu"

export interface AheadChoice {
  deckId: string
  deckName: string
  icon: string | null
  count: number
}

export interface AheadOptions {
  /** Cards due tomorrow across every deck. */
  tomorrow: number
  /** Cards due in the next 7 days across every deck. */
  week: number
  three: readonly AheadChoice[]
  seven: readonly AheadChoice[]
}

export const NO_AHEAD: AheadOptions = Object.freeze({ tomorrow: 0, week: 0, three: Object.freeze([]), seven: Object.freeze([]) })

const PER_WINDOW = 3

/** Per window, the busiest decks first. */
export function aheadOptions(
  forecasts: readonly DeckForecastDto[] | undefined,
  decks: readonly DeckSummaryDto[] | undefined,
): AheadOptions {
  if (!forecasts || !decks) return NO_AHEAD
  const three: AheadChoice[] = []
  const seven: AheadChoice[] = []
  let tomorrow = 0
  let week = 0
  for (const forecast of forecasts) {
    const deck = decks.find((candidate) => candidate.id === forecast.deckId)
    if (!deck) continue
    const { ahead3, ahead7 } = aheadCounts(forecast.days)
    const choice = { deckId: deck.id, deckName: deck.name, icon: deck.icon }
    if (ahead3) three.push({ ...choice, count: ahead3 })
    if (ahead7) seven.push({ ...choice, count: ahead7 })
    tomorrow += forecast.days[1]?.due ?? 0
    week += ahead7 ?? 0
  }
  const top = (choices: AheadChoice[]) => choices.sort((a, b) => b.count - a.count).slice(0, PER_WINDOW)
  return { tomorrow, week, three: top(three), seven: top(seven) }
}
