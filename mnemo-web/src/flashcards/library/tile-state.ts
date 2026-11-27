import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"

/** What a deck's tile says about it, shared by the tile and its summary. */
export type TileStatus = "due" | "new" | "never" | "done" | "empty"

export interface TileState {
  status: TileStatus
  /** Learning and review cards waiting, which the tile counts as one number. */
  reviews: number
  fresh: number
  /** The forecast's day key of the next scheduled reviews, or null when there are none. */
  nextDay: string | null
}

export function tileState(deck: DeckSummaryDto, forecast: readonly ForecastDayDto[] | undefined): TileState {
  const reviews = deck.dueCounts.learning + deck.dueCounts.due
  const fresh = deck.dueCounts.new
  const nextDay = forecast?.slice(1).find((day) => day.due > 0)?.day ?? null

  let status: TileStatus
  if (deck.totalCards === 0) status = "empty"
  else if (reviews > 0) status = "due"
  else if (fresh > 0) status = deck.lastStudied === null ? "never" : "new"
  else status = "done"

  return { status, reviews, fresh, nextDay }
}

/** A forecast day key as a weekday name. */
export function weekdayLabel(day: string, locale: string, width: "short" | "narrow"): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { weekday: width, timeZone: "UTC" })
}

/** Bar heights for the week chart: square root keeps a busy day from flattening the quiet ones. */
export function weekBarHeight(value: number, max: number, tallest: number): number {
  if (value <= 0 || max <= 0) return 0
  return Math.max(4, Math.round(tallest * Math.sqrt(value / max)))
}
