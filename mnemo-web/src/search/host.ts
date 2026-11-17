import { apiFetch, apiSend } from "@/api/client"
import type { CardViewDto, GlobalSearchResponseDto } from "@/api/types"

import { HOST_LIMIT } from "./model"

export function searchHost(query: string, signal?: AbortSignal): Promise<GlobalSearchResponseDto> {
  const params = new URLSearchParams({
    q: query,
    limit: String(HOST_LIMIT),
    kinds: "notes,flashcards,mindmaps",
    matchAll: "true",
    fuzzy: "false",
  })
  return apiFetch<GlobalSearchResponseDto>(`/search?${params.toString()}`, { signal })
}

export function warmSearch(): void {
  void apiSend("/search/warm", { method: "POST" }).catch(() => undefined)
}

export function fetchCardView(cardId: string, signal?: AbortSignal): Promise<CardViewDto> {
  return apiFetch<CardViewDto>(`/flashcards/cards/${encodeURIComponent(cardId)}/view`, { signal })
}
