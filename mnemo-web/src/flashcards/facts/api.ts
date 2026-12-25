import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError, jsonBody, retryUnlessMissing } from "@/api/client"
import type {
  CardTypeDto,
  CardTypePreflightDto,
  CardTypeSummaryDto,
  FactDto,
  FactSavedDto,
  SaveCardTypeDto,
  SaveFactDto,
} from "@/api/types"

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
    retry: retryUnlessMissing,
  })
}

export function saveFact(body: SaveFactDto): Promise<FactSavedDto> {
  return body.id
    ? apiFetch<FactSavedDto>(`/facts/${body.id}`, jsonBody(body, "PUT"))
    : apiFetch<FactSavedDto>("/facts", jsonBody(body))
}

/** Drops the second version sync kept of one field after the user picked one. */
export function clearSyncConflict(factId: string, fieldId: string): Promise<void> {
  return apiSend(`/facts/${encodeURIComponent(factId)}/sync-conflicts/${encodeURIComponent(fieldId)}`, { method: "DELETE" })
}

export function saveCardType(body: SaveCardTypeDto): Promise<CardTypeDto> {
  return body.id
    ? apiFetch<CardTypeDto>(`/card-types/${body.id}`, jsonBody(body, "PUT"))
    : apiFetch<CardTypeDto>("/card-types", jsonBody(body))
}

export function deleteCardType(typeId: string): Promise<void> {
  return apiSend(`/card-types/${typeId}`, { method: "DELETE" })
}

export function previewCardTypeSave(typeId: string, body: SaveCardTypeDto): Promise<CardTypePreflightDto> {
  return apiFetch<CardTypePreflightDto>(`/card-types/${typeId}/preflight`, jsonBody(body))
}

// Rows and queues depend on these queries. Counts do too.
export function useRefreshAfterFactWrite() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ["flashcards"] })
}
