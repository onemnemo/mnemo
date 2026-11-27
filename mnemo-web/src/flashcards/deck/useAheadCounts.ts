import { useDeckForecastsQuery } from "../api"
import { aheadCounts, NO_AHEAD, type AheadCounts } from "./study-menu"

export function useAheadCounts(deckId: string): AheadCounts {
  const forecasts = useDeckForecastsQuery(8)
  if (!forecasts.data) return NO_AHEAD
  return aheadCounts(forecasts.data.find((forecast) => forecast.deckId === deckId)?.days ?? [])
}
