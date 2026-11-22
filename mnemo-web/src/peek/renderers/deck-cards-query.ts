import { useInfiniteQuery } from "@tanstack/react-query"

import { apiFetch, type ApiError } from "@/api/client"
import type { CardPageDto } from "@/api/types"
import { deckKey } from "@/flashcards/api"
import { PAGE_SIZE } from "@/flashcards/deck/cards"

import { nextCardOffset } from "./deck-cards"

/** Under the deck's own key, so every card mutation that invalidates the deck refreshes it. */
export function useDeckCardsPaged(deckId: string) {
  return useInfiniteQuery<CardPageDto, ApiError>({
    queryKey: [...deckKey(deckId), "peek-cards"],
    queryFn: ({ pageParam }) =>
      apiFetch<CardPageDto>(`/decks/${deckId}/cards?sort=created&offset=${String(pageParam)}&limit=${String(PAGE_SIZE)}`),
    initialPageParam: 0,
    getNextPageParam: (_last, pages) => nextCardOffset(pages),
  })
}
