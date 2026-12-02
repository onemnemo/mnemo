import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type {
  CardPageDto,
  CardSort,
  CardStateFilter,
  CardType,
  CardDto,
  CreateCardDto,
  DeckSummaryDto,
  UpdateCardDto,
} from "@/api/types"
import type { TrashActionDto } from "@/trash/types"

import { deckKey, libraryKey } from "../api"

// Re-exported so existing importers keep working.
export { deckKey }

// A move can change a second deck. It invalidates all of them.
const everyDeckKey = ["flashcards", "deck"] as const
const DECK_STALE_MS = 30_000

export interface CardQuery {
  text: string
  state: CardStateFilter
  tag: string | null
  type: CardType | null
  // Never forgotten means maxLapses 0.
  minLapses: number | null
  maxLapses: number | null
  sort: CardSort
  sortDescending: boolean
  offset: number
  limit: number
}

function cardsPath(deckId: string, query: CardQuery): string {
  const params = new URLSearchParams({
    sort: query.sort,
    offset: String(query.offset),
    limit: String(query.limit),
  })
  if (query.text.trim()) params.set("text", query.text.trim())
  if (query.state !== "all") params.set("state", query.state)
  if (query.tag) params.set("tag", query.tag)
  if (query.type) params.set("type", query.type)
  // Zero is a real bound. These check for null.
  if (query.minLapses !== null) params.set("minLapses", String(query.minLapses))
  if (query.maxLapses !== null) params.set("maxLapses", String(query.maxLapses))
  if (query.sortDescending) params.set("desc", "true")
  return `/decks/${deckId}/cards?${params.toString()}`
}

export function deckQueryOptions(deckId: string) {
  return queryOptions<DeckSummaryDto, ApiError>({
    queryKey: [...deckKey(deckId), "summary"],
    queryFn: () => apiFetch<DeckSummaryDto>(`/decks/${deckId}`),
    // Short because due counts move with the clock. Writes and study sessions invalidate it.
    staleTime: DECK_STALE_MS,
    // A missing deck is a navigation signal and not a transient failure.
    retry: (_count, error) => error.status !== 404,
  })
}

export function useDeckQuery(deckId: string) {
  return useQuery(deckQueryOptions(deckId))
}

export function useCardsQuery(deckId: string, query: CardQuery) {
  return useQuery<CardPageDto, ApiError>({
    queryKey: [...deckKey(deckId), "cards", query],
    queryFn: () => apiFetch<CardPageDto>(cardsPath(deckId, query)),
    placeholderData: (previous) => previous,
  })
}

export function useCardTagsQuery(deckId: string) {
  return useQuery<string[], ApiError>({
    queryKey: [...deckKey(deckId), "card-tags"],
    queryFn: () => apiFetch<string[]>(`/decks/${deckId}/card-tags`),
  })
}

// The batch endpoints take an id list.
export async function fetchAllCardIds(deckId: string): Promise<string[]> {
  const ids: string[] = []
  const limit = 200
  for (let offset = 0; ; offset += limit) {
    const page = await apiFetch<CardPageDto>(`/decks/${deckId}/cards?offset=${offset}&limit=${limit}`)
    ids.push(...page.items.map((item) => item.card.id))
    if (offset + limit >= page.totalCount) return ids
  }
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

function useCardMutation<TArgs, TResult = unknown>(deckId: string, mutationFn: (args: TArgs) => Promise<TResult>) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    // Not awaited. The save resolves before the refetches finish.
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: deckKey(deckId) })
      void client.invalidateQueries({ queryKey: libraryKey })
    },
  })
}

export function useCreateCard(deckId: string) {
  return useCardMutation(deckId, (body: CreateCardDto) =>
    apiFetch<CardDto>(`/decks/${deckId}/cards`, json(body)),
  )
}

export function useUpdateCard(deckId: string) {
  return useCardMutation(deckId, ({ id, ...body }: UpdateCardDto & { id: string }) =>
    apiSend(`/cards/${id}`, { ...json(body), method: "PUT" }),
  )
}

// One batch. Undo restores the cards together.
export function useDeleteCards(deckId: string) {
  return useCardMutation(deckId, (cardIds: string[]) => apiFetch<TrashActionDto>("/cards/delete", json({ cardIds })))
}

// Invalidates every open deck. The target deck is not this one.
export function useMoveCards(_deckId: string) {
  const client = useQueryClient()
  return useMutation<unknown, ApiError, { cardIds: string[]; targetDeckId: string }>({
    mutationFn: ({ cardIds, targetDeckId }) => apiSend("/cards/move", json({ cardIds, targetDeckId })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: everyDeckKey })
      await client.invalidateQueries({ queryKey: libraryKey })
    },
  })
}

export function useSuspendCards(deckId: string) {
  return useCardMutation(deckId, ({ cardIds, value }: { cardIds: string[]; value: boolean }) =>
    apiSend("/cards/suspend", json({ cardIds, value })),
  )
}

export function useFlagCards(deckId: string) {
  return useCardMutation(deckId, ({ cardIds, value }: { cardIds: string[]; value: boolean }) =>
    apiSend("/cards/flag", json({ cardIds, value })),
  )
}

export function useTagCards(deckId: string) {
  return useCardMutation(deckId, ({ cardIds, tag }: { cardIds: string[]; tag: string }) =>
    apiSend("/cards/tag", json({ cardIds, tag })),
  )
}
