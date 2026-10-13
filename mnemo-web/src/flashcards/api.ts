import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type {
  CreateDeckDto,
  DeckSummaryDto,
  DueCountsDto,
  FolderDto,
  DeckForecastDto,
  ForecastDayDto,
  MoveDeckDto,
  RetentionTrendPointDto,
  UpdateDeckDto,
} from "@/api/types"
import { queryClient } from "@/app/query-client"
import { invalidateLibrary } from "@/library/keys"
import type { TrashActionDto } from "@/trash/types"

// Mutations invalidate the whole library key. A move changes counts and order together.
export const libraryKey = ["flashcards", "library"] as const
export const decksKey = [...libraryKey, "decks"] as const
const foldersKey = [...libraryKey, "folders"] as const
// Stops the sidebar and the page from fetching the list twice.
const DECKS_STALE_MS = 2_000
export const aggregateDueKey = [...libraryKey, "due"] as const
export const forecastKey = (days: number) => [...libraryKey, "forecast", days] as const

/** Refetches the library, every open deck and the card browser after a change made elsewhere. */
export function invalidateFlashcardLibrary(client: QueryClient): Promise<void[]> {
  return Promise.all([
    client.invalidateQueries({ queryKey: libraryKey }),
    client.invalidateQueries({ queryKey: ["flashcards", "deck"] }),
    client.invalidateQueries({ queryKey: ["flashcards", "browse"] }),
  ])
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

export function useDecksQuery(enabled = true) {
  return useQuery<DeckSummaryDto[], ApiError>({
    queryKey: decksKey,
    queryFn: () => apiFetch<DeckSummaryDto[]>("/decks"),
    enabled,
    staleTime: DECKS_STALE_MS,
  })
}

export function useFoldersQuery() {
  return useQuery<FolderDto[], ApiError>({
    queryKey: foldersKey,
    queryFn: () => apiFetch<FolderDto[]>("/deck-folders"),
  })
}

// The banner needs this unfiltered by search.
export function useAggregateDueQuery() {
  return useQuery<DueCountsDto, ApiError>({
    queryKey: aggregateDueKey,
    queryFn: () => apiFetch<DueCountsDto>("/study/due"),
  })
}

// Shares the library key. Deck mutations already invalidate it.
export function useReviewForecastQuery(days: number) {
  return useQuery<ForecastDayDto[], ApiError>({
    queryKey: forecastKey(days),
    queryFn: () => apiFetch<ForecastDayDto[]>(`/study/forecast?days=${days}`),
  })
}

export function useDeckForecastsQuery(days: number, enabled = true) {
  return useQuery<DeckForecastDto[], ApiError>({
    queryKey: [...libraryKey, "forecast", "decks", days] as const,
    queryFn: () => apiFetch<DeckForecastDto[]>(`/study/forecast/decks?days=${days}`),
    enabled,
  })
}

// The service caps days at 90. This is not a hook since callers fan out over decks.
export function fetchRetentionTrend(deckId: string, days: number): Promise<RetentionTrendPointDto[]> {
  return apiFetch<RetentionTrendPointDto[]>(`/decks/${encodeURIComponent(deckId)}/retention-trend?days=${days}`)
}

// Own key. Renaming a deck then does not refetch every card page.
export const deckKey = (deckId: string) => ["flashcards", "deck", deckId] as const

/**
 * Study and test writes change due counts and last studied dates. Marks cached flashcard reads stale
 * without a request so the session is not slowed. It also runs on failure because the host may have
 * saved before the error.
 */
export function afterStudyWrite<T>(write: Promise<T>): Promise<T> {
  return write.finally(() => void queryClient.invalidateQueries({ queryKey: ["flashcards"], refetchType: "none" }))
}

function useLibraryMutation<TArgs, TResult = unknown>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  alsoInvalidate?: (args: TArgs) => readonly (readonly unknown[])[],
) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    onSuccess: (_result, args) => {
      void client.invalidateQueries({ queryKey: libraryKey })
      invalidateLibrary(client)
      for (const queryKey of alsoInvalidate?.(args) ?? []) void client.invalidateQueries({ queryKey })
    },
  })
}

export function useCreateDeck() {
  return useLibraryMutation((body: CreateDeckDto) => apiFetch<DeckSummaryDto>("/decks", json(body)))
}

export function useUpdateDeck() {
  return useLibraryMutation(
    ({ id, ...body }: UpdateDeckDto & { id: string }) =>
      apiSend(`/decks/${id}`, { ...json(body), method: "PUT" }),
    // The deck page reads its summary outside the library key. Invalidate it here too.
    ({ id }) => [[...deckKey(id), "summary"]],
  )
}

// The deck page reads its summary outside the library key. A deleted deck must show as gone when reopened.
export function useDeleteDeck() {
  return useLibraryMutation(
    (id: string) => apiFetch<TrashActionDto>(`/decks/${id}`, { method: "DELETE" }),
    (id) => [deckKey(id)],
  )
}

export function useMoveDeck() {
  return useLibraryMutation(
    ({ id, ...body }: MoveDeckDto & { id: string }) => apiSend(`/decks/${id}/move`, json(body)),
    ({ id }) => [deckKey(id)],
  )
}
