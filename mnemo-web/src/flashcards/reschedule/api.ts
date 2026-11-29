import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type { NewQueueDto, RepositionCardsDto, ResetCardsDto, SetCardsDueDto } from "@/api/types"

import { deckKey, libraryKey } from "../api"
import { browseKey } from "../browse/api"
import type { RescheduleRequest } from "./reschedule"

// Prefix of every deck's card key. A mutation reaches every open deck.
const everyDeckKey = ["flashcards", "deck"] as const

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

export function rescheduleCall(request: RescheduleRequest): { path: string; body: SetCardsDueDto | ResetCardsDto | RepositionCardsDto } {
  switch (request.mode) {
    case "due":
      return {
        path: "/cards/reschedule/due",
        body: { cardIds: request.cardIds, days: request.days, matchInterval: request.matchInterval },
      }
    case "reset":
      return { path: "/cards/reschedule/reset", body: { cardIds: request.cardIds, keepCounts: request.keepCounts } }
    case "position":
      return {
        path: "/cards/reschedule/position",
        body: { cardIds: request.cardIds, place: request.place, position: request.position },
      }
  }
}

// Due dates and start-overs both change the library counts.
export function useRescheduleCards() {
  const client = useQueryClient()
  return useMutation<unknown, ApiError, RescheduleRequest>({
    mutationFn: (request) => {
      const { path, body } = rescheduleCall(request)
      return apiSend(path, json(body))
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: browseKey })
      await client.invalidateQueries({ queryKey: everyDeckKey })
      await client.invalidateQueries({ queryKey: libraryKey })
    },
  })
}

// Keyed under the deck so every card mutation refreshes it. No deck disables it.
export function useNewQueueQuery(deckId: string | null) {
  return useQuery<NewQueueDto, ApiError>({
    queryKey: [...deckKey(deckId ?? ""), "new-queue"],
    queryFn: () => apiFetch<NewQueueDto>(`/decks/${deckId}/new-queue`),
    enabled: deckId !== null,
  })
}
