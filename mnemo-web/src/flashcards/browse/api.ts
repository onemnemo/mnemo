import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type { CardPageDto, CardSort, CardStateFilter } from "@/api/types"
import type { TrashActionDto } from "@/trash/types"

import { libraryKey } from "../api"

const everyDeckKey = ["flashcards", "deck"] as const

export const browseKey = ["flashcards", "browse"] as const

export interface BrowseQuery {
  text: string
  state: CardStateFilter
  tag: string | null
  deckId: string | null
  cardTypeId: string | null
  // Never forgotten means maxLapses 0.
  minLapses: number | null
  maxLapses: number | null
  sort: CardSort
  sortDescending: boolean
  offset: number
  limit: number
}

function browsePath(query: BrowseQuery): string {
  const params = new URLSearchParams({
    sort: query.sort,
    offset: String(query.offset),
    limit: String(query.limit),
  })
  if (query.text.trim()) params.set("text", query.text.trim())
  if (query.state !== "all") params.set("state", query.state)
  if (query.tag) params.set("tag", query.tag)
  if (query.deckId) params.set("deckId", query.deckId)
  if (query.cardTypeId) params.set("cardTypeId", query.cardTypeId)
  // Zero is a real bound. These check for null.
  if (query.minLapses !== null) params.set("minLapses", String(query.minLapses))
  if (query.maxLapses !== null) params.set("maxLapses", String(query.maxLapses))
  if (query.sortDescending) params.set("desc", "true")
  return `/cards?${params.toString()}`
}

export function useBrowseCardsQuery(query: BrowseQuery) {
  return useQuery<CardPageDto, ApiError>({
    queryKey: [...browseKey, "cards", query],
    queryFn: () => apiFetch<CardPageDto>(browsePath(query)),
    placeholderData: (previous) => previous,
  })
}

export function useBrowseTagsQuery() {
  return useQuery<string[], ApiError>({
    queryKey: [...browseKey, "card-tags"],
    queryFn: () => apiFetch<string[]>("/card-tags"),
  })
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

function useBrowseMutation<TArgs, TResult = unknown>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: browseKey })
      await client.invalidateQueries({ queryKey: everyDeckKey })
      await client.invalidateQueries({ queryKey: libraryKey })
    },
  })
}

// One batch. Undo restores the cards together.
export function useBrowseDeleteCards() {
  return useBrowseMutation((cardIds: string[]) => apiFetch<TrashActionDto>("/cards/delete", json({ cardIds })))
}

export function useBrowseMoveCards() {
  return useBrowseMutation(({ cardIds, targetDeckId }: { cardIds: string[]; targetDeckId: string }) =>
    apiSend("/cards/move", json({ cardIds, targetDeckId })),
  )
}

export function useBrowseSuspendCards() {
  return useBrowseMutation(({ cardIds, value }: { cardIds: string[]; value: boolean }) =>
    apiSend("/cards/suspend", json({ cardIds, value })),
  )
}

export function useBrowseFlagCards() {
  return useBrowseMutation(({ cardIds, value }: { cardIds: string[]; value: boolean }) =>
    apiSend("/cards/flag", json({ cardIds, value })),
  )
}

export function useBrowseTagCards() {
  return useBrowseMutation(({ cardIds, tag }: { cardIds: string[]; tag: string }) =>
    apiSend("/cards/tag", json({ cardIds, tag })),
  )
}
