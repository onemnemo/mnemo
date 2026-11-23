import { useMemo } from "react"

import type { CardViewDto, DeckSummaryDto } from "@/api/types"

import { usePresetsQuery } from "../presets/api"
import { introductionDay } from "./cards"

const NO_ITEMS: CardViewDto[] = []

/** The study day each new card on the page is introduced, by card id. A card the queue will not draw is left out. */
export function useIntroductionDays(deck: DeckSummaryDto | undefined, items: CardViewDto[] = NO_ITEMS): Map<string, number | null> {
  const hasNew = items.some((item) => item.introPosition != null)
  const presets = usePresetsQuery(hasNew)
  const perDay = presets.data?.find((preset) => preset.id === deck?.presetId)?.newPerDay
  const todayRemaining = deck?.dueCounts.new ?? 0

  return useMemo(() => {
    const days = new Map<string, number | null>()
    if (perDay === undefined) return days
    for (const item of items) {
      if (item.introPosition != null) days.set(item.card.id, introductionDay(item.introPosition, todayRemaining, perDay))
    }
    return days
  }, [perDay, todayRemaining, items])
}
