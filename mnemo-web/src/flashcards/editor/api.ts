import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError, jsonBody, retryUnlessMissing } from "@/api/client"
import type { CardDto, CreateCardDto, UpdateCardDto } from "@/api/types"

import { deckKey } from "../deck/api"

// Keyed under its deck. A save refetches it with the deck.
export function useCardQuery(deckId: string, cardId: string | null) {
  return useQuery<CardDto, ApiError>({
    queryKey: [...deckKey(deckId), "card", cardId],
    queryFn: () => apiFetch<CardDto>(`/cards/${cardId}`),
    enabled: cardId !== null,
    retry: retryUnlessMissing,
  })
}

// Saving invalidates every flashcard query because a card can move to another deck.
function useEditorSave<TArgs>(mutationFn: (args: TArgs) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation<unknown, ApiError, TArgs>({
    mutationFn,
    // Not awaited. The save resolves before the refetches finish.
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["flashcards"] })
    },
  })
}

export function useCreateCard() {
  return useEditorSave(({ deckId, ...body }: CreateCardDto & { deckId: string }) =>
    apiFetch<CardDto>(`/decks/${deckId}/cards`, jsonBody(body)),
  )
}

export function useUpdateCard() {
  return useEditorSave(({ cardId, ...body }: UpdateCardDto & { cardId: string }) =>
    apiSend(`/cards/${cardId}`, jsonBody(body, "PUT")),
  )
}
