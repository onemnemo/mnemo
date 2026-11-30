import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type {
  CardTypeDto,
  CardTypePreflightDto,
  CardTypeSummaryDto,
  FactDto,
  FactSavedDto,
  SaveCardTypeDto,
  SaveFactDto,
} from "@/api/types"
import type { TrashActionDto } from "@/trash/types"

export const cardTypesKey = ["flashcards", "card-types"] as const

export function useCardTypesQuery(enabled = true) {
  return useQuery<CardTypeSummaryDto[], ApiError>({
    queryKey: cardTypesKey,
    queryFn: () => apiFetch<CardTypeSummaryDto[]>("/card-types"),
    enabled,
  })
}

export function useFactForCardQuery(cardId: string | null) {
  return useQuery<FactDto, ApiError>({
    queryKey: ["flashcards", "fact-for-card", cardId],
    queryFn: () => apiFetch<FactDto>(`/cards/${cardId}/fact`),
    enabled: cardId !== null,
    retry: (_count, error) => error.status !== 404,
  })
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

export function saveFact(body: SaveFactDto): Promise<FactSavedDto> {
  return body.id
    ? apiFetch<FactSavedDto>(`/facts/${body.id}`, { ...json(body), method: "PUT" })
    : apiFetch<FactSavedDto>("/facts", json(body))
}

/** Drops the second version sync kept of one field, once someone has picked between the two. */
export function clearSyncConflict(factId: string, fieldId: string): Promise<void> {
  return apiSend(`/facts/${encodeURIComponent(factId)}/sync-conflicts/${encodeURIComponent(fieldId)}`, { method: "DELETE" })
}

export function deleteFacts(factIds: string[]): Promise<TrashActionDto> {
  return apiFetch<TrashActionDto>("/facts/delete", json({ factIds }))
}

export function saveCardType(body: SaveCardTypeDto): Promise<CardTypeDto> {
  return body.id
    ? apiFetch<CardTypeDto>(`/card-types/${body.id}`, { ...json(body), method: "PUT" })
    : apiFetch<CardTypeDto>("/card-types", json(body))
}

export function deleteCardType(typeId: string): Promise<void> {
  return apiSend(`/card-types/${typeId}`, { method: "DELETE" })
}

export function previewCardTypeSave(typeId: string, body: SaveCardTypeDto): Promise<CardTypePreflightDto> {
  return apiFetch<CardTypePreflightDto>(`/card-types/${typeId}/preflight`, json(body))
}

// Rows and queues depend on these queries. Counts do too.
export function useRefreshAfterFactWrite() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ["flashcards"] })
}
