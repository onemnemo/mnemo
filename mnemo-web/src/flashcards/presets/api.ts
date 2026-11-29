import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type { DeckSummaryDto, OptimizeWeightsDto, PresetDto, SavePresetDto } from "@/api/types"

import { deckKey } from "../deck/api"

export const presetsKey = ["flashcards", "presets"] as const

export function usePresetsQuery(enabled: boolean) {
  return useQuery<PresetDto[], ApiError>({
    queryKey: presetsKey,
    queryFn: () => apiFetch<PresetDto[]>("/presets"),
    enabled,
    // Only the dialog reads this. A refetch would fight its drafts.
    staleTime: Infinity,
  })
}

// Shares the deck page's cache key. No request is made while that deck is on screen.
export function useDeckPresetQuery(deckId: string | null) {
  return useQuery<DeckSummaryDto, ApiError>({
    queryKey: [...deckKey(deckId ?? ""), "summary"],
    queryFn: () => apiFetch<DeckSummaryDto>(`/decks/${deckId}`),
    enabled: deckId !== null,
  })
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

export function createPreset(body: SavePresetDto): Promise<PresetDto> {
  return apiFetch<PresetDto>("/presets", json(body))
}

export function updatePreset(presetId: string, body: SavePresetDto): Promise<PresetDto> {
  return apiFetch<PresetDto>(`/presets/${presetId}`, { ...json(body), method: "PUT" })
}

export function deletePreset(presetId: string): Promise<void> {
  return apiSend(`/presets/${presetId}`, { method: "DELETE" })
}

// Closing the dialog aborts the request. That stops the server's fit.
export function optimizePreset(presetId: string, signal?: AbortSignal): Promise<OptimizeWeightsDto> {
  return apiFetch<OptimizeWeightsDto>(`/presets/${presetId}/optimize`, { method: "POST", signal })
}

export function applyPresetWeights(presetId: string, weights: number[] | null): Promise<PresetDto> {
  return apiFetch<PresetDto>(`/presets/${presetId}/weights`, {
    ...json({ weights }),
    method: "PUT",
  })
}

export function assignDeckPreset(deckId: string, presetId: string): Promise<void> {
  return apiSend(`/decks/${deckId}/preset`, json({ presetId }))
}

// Naming the affected caches needs every bound deck. Use the root key instead.
export function useRefreshAfterPresetWrite() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ["flashcards"] })
}
