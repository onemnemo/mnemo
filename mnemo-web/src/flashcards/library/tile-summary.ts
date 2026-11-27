import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import type { TileState } from "./tile-state"
import { weekdayLabel } from "./tile-state"

/** The tile's status as one line of text, for the accessible name. */
export function tileSummary(state: TileState, t: TranslateFn, language: string): string {
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  switch (state.status) {
    case "due":
      return tPlural(t, "Flashcards", "TileSummaryDue", state.reviews)
    case "new":
      return tPlural(t, "Flashcards", "TileSummaryNew", state.fresh)
    case "never":
      return `${fc("SummaryNewFormat", { 0: state.fresh })}, ${fc("TileLabelNotStarted")}`
    case "empty":
      return fc("DeckEmptyTitle")
    case "done":
      return state.nextDay ? `${weekdayLabel(state.nextDay, language, "short")} ${fc("TileLabelNextDue")}` : fc("DeckCaughtUp")
  }
}
