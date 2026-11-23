import type { ForecastDayDto } from "@/api/types"
import type { navigate } from "@/app/router"

import { useDeckForecastsQuery } from "../api"

export interface AheadCounts {
  /** Null while the forecast loads, so no number shows instead of 0. */
  ahead3: number | null
  ahead7: number | null
}

const NONE: AheadCounts = { ahead3: null, ahead7: null }

/** A deck's forecast summed over the days after today. */
export function aheadCounts(days: readonly ForecastDayDto[] | undefined): AheadCounts {
  if (!days) return NONE
  const within = (last: number) => days.slice(1, last + 1).reduce((sum, day) => sum + day.due, 0)
  return { ahead3: within(3), ahead7: within(7) }
}

export function useAheadCounts(deckId: string): AheadCounts {
  const forecasts = useDeckForecastsQuery(8)
  if (!forecasts.data) return NONE
  return aheadCounts(forecasts.data.find((forecast) => forecast.deckId === deckId)?.days ?? [])
}

/** The day a window reaches: a weekday, with the date from the seventh day on. */
export function aheadByLabel(daysAhead: number, locale: string, now: Date): string {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead)
  const options: Intl.DateTimeFormatOptions =
    daysAhead < 7 ? { weekday: "long" } : { weekday: "long", month: "long", day: "numeric" }
  try {
    return new Intl.DateTimeFormat(locale, options).format(target)
  } catch {
    return new Intl.DateTimeFormat("en", options).format(target)
  }
}

export type StudyGo = (...route: Parameters<typeof navigate>) => void

/** What every look of the study menu needs to draw its rows and start a session. */
export interface StudyMenuProps {
  deckId: string
  reviewCount: number
  cramDueCount: number
  allCount: number
  ahead3: number | null
  ahead7: number | null
  go: StudyGo
}

/** A known zero. A count still loading is not empty. */
export function isEmpty(count: number | null): boolean {
  return count === 0
}
