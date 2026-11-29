import { useCallback } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { ApiError } from "@/api/client"
import type { DeckSummaryDto } from "@/api/types"
import { fetchRetentionTrend, useDecksQuery } from "@/flashcards/api"

import { deckFanOutKey, deckFanOutRoot } from "../../api"
import { trendDelta, weightedRetention, type DeckRetention } from "./memory"

export const RETENTION_DAYS = 30

const TREND_DAYS = 14

export const RETENTION_FAN_OUT = "retention"

export interface FlashcardMemoryData {
  state: "loading" | "error" | "empty" | "ready"
  retentionPercent: number
  trendDeckName: string
  trendDelta: number
  trendDays: number
  retry: () => void
}

interface MemoryResult {
  retentionPercent: number
  trend: (number | null)[]
  trendDeckName: string
}

// Both run in one query so the widget has a single loading state.
async function loadMemory(decks: readonly DeckSummaryDto[]): Promise<MemoryResult | null> {
  const volumes = await Promise.all(
    // Retention comes from the deck list. Only volume is fetched.
    decks.map(async (deck): Promise<DeckRetention> => {
      const trend = await fetchRetentionTrend(deck.id, RETENTION_DAYS)
      return {
        deckId: deck.id,
        name: deck.name,
        retentionPercent: deck.retentionPercent,
        volume: trend.reduce((total, point) => total + point.reviewsCount, 0),
      }
    }),
  )

  const weighted = weightedRetention(volumes)
  if (weighted === null) return null

  const trend = await fetchRetentionTrend(weighted.busiest.deckId, TREND_DAYS)

  return {
    retentionPercent: weighted.retentionPercent,
    trend: trend.map((point) => point.retentionPercent),
    trendDeckName: weighted.busiest.name,
  }
}

export function useFlashcardMemory(): FlashcardMemoryData {
  const decks = useDecksQuery()
  const deckList = decks.data
  const memory = useQuery<MemoryResult | null, ApiError>({
    queryKey: deckFanOutKey(RETENTION_FAN_OUT, (deckList ?? []).map((deck) => deck.id)),
    queryFn: () => loadMemory(deckList ?? []),
    enabled: deckList !== undefined,
  })

  const client = useQueryClient()
  const refetchDecks = decks.refetch
  // Invalidated by prefix. A retry then does not rebuild the deck-id half of the key.
  const retry = useCallback(() => {
    void client.invalidateQueries({ queryKey: deckFanOutRoot(RETENTION_FAN_OUT) })
    void refetchDecks()
  }, [client, refetchDecks])

  const state = decks.isError || memory.isError
    ? "error"
    : deckList === undefined || memory.isPending
      ? "loading"
      : memory.data === null
        ? "empty"
        : "ready"

  const trend = memory.data?.trend ?? []

  return {
    state,
    retentionPercent: memory.data?.retentionPercent ?? 0,
    trendDeckName: memory.data?.trendDeckName ?? "",
    trendDelta: trendDelta(trend),
    trendDays: TREND_DAYS,
    retry,
  }
}
