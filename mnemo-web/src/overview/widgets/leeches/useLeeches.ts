import { useCallback } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, ApiError } from "@/api/client"
import type { CardPageDto, DeckSummaryDto } from "@/api/types"
import { useDecksQuery } from "@/flashcards/api"
import { LEECH_LAPSES } from "@/flashcards/leeches"

import { deckFanOutKey, deckFanOutRoot } from "../../api"
import { rankLeeches, type LeechRow } from "./leeches"

export const LEECHES_FAN_OUT = "leeches"

// Enough per deck that the ranking is exact for every row shown.
const PER_DECK = 8

const SHOWN = 8

export interface LeechesData {
  state: "loading" | "error" | "empty" | "ready"
  rows: LeechRow[]
  total: number
  retry: () => void
}

async function loadLeeches(decks: readonly DeckSummaryDto[]) {
  const perDeck = await Promise.all(
    decks.map(async (deck) => {
      const query = new URLSearchParams({
        minLapses: String(LEECH_LAPSES),
        sort: "lapses",
        desc: "true",
        limit: String(PER_DECK),
      })
      const page = await apiFetch<CardPageDto>(`/decks/${encodeURIComponent(deck.id)}/cards?${query}`)
      return { deckId: deck.id, deckName: deck.name, cards: page.items, total: page.totalCount }
    }),
  )

  return {
    rows: rankLeeches(perDeck, SHOWN),
    // Use the server's count per deck so the header counts every slipping card.
    total: perDeck.reduce((sum, deck) => sum + deck.total, 0),
  }
}

// No library-wide query exists. This fans out over the per-deck card query.
export function useLeeches(): LeechesData {
  const decks = useDecksQuery()
  const deckList = decks.data

  const leeches = useQuery<{ rows: LeechRow[]; total: number }, ApiError>({
    queryKey: deckFanOutKey(LEECHES_FAN_OUT, (deckList ?? []).map((deck) => deck.id)),
    queryFn: () => loadLeeches(deckList ?? []),
    enabled: deckList !== undefined,
  })

  const client = useQueryClient()
  const refetchDecks = decks.refetch
  // Invalidated by prefix. A retry then does not rebuild the deck-id half of the key.
  const retry = useCallback(() => {
    void client.invalidateQueries({ queryKey: deckFanOutRoot(LEECHES_FAN_OUT) })
    void refetchDecks()
  }, [client, refetchDecks])

  const state = decks.isError || leeches.isError
    ? "error"
    : deckList === undefined || leeches.isPending
      ? "loading"
      : leeches.data.rows.length === 0
        ? "empty"
        : "ready"

  return { state, rows: leeches.data?.rows ?? [], total: leeches.data?.total ?? 0, retry }
}
