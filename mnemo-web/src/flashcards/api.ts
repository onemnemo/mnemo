import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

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
import { invalidateLibrary } from "@/library/keys"
import type { TrashActionDto } from "@/trash/types"

// Query keys for the library. Every mutation invalidates the whole library key
// rather than patching caches by hand: folder and deck moves change counts,
// aggregates and ordering together, so a partial update is a bug waiting to happen.
export const libraryKey = ["flashcards", "library"] as const
export const decksKey = [...libraryKey, "decks"] as const
const foldersKey = [...libraryKey, "folders"] as const
/** The sidebar and the page that opens with it both read the list. This keeps the second mount from asking again. */
const DECKS_STALE_MS = 2_000
export const aggregateDueKey = [...libraryKey, "due"] as const
export const forecastKey = (days: number) => [...libraryKey, "forecast", days] as const

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

/**
 * Every deck with its counts.
 *
 * `enabled` is for the surfaces that only sometimes need the library: a mindmap resolves deck
 * references against it, and a map with no deck nodes should not be paying for the whole library.
 */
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

/**
 * Due counts across every deck, each capped by its own preset's daily limits.
 * The library banner reports this rather than summing the visible rows, so a
 * search filter never changes what it says is waiting.
 */
export function useAggregateDueQuery() {
  return useQuery<DueCountsDto, ApiError>({
    queryKey: aggregateDueKey,
    queryFn: () => apiFetch<DueCountsDto>("/study/due"),
  })
}

/**
 * What the scheduler will hand back over the next `days` UTC days across the library, today first.
 *
 * Under the library key, not a key of its own: adding, deleting or moving a deck changes the
 * projection, and those mutations already invalidate this key wholesale.
 */
export function useReviewForecastQuery(days: number) {
  return useQuery<ForecastDayDto[], ApiError>({
    queryKey: forecastKey(days),
    queryFn: () => apiFetch<ForecastDayDto[]>(`/study/forecast?days=${days}`),
  })
}

/** The review forecast per deck, one request for every deck. */
export function useDeckForecastsQuery(days: number, enabled = true) {
  return useQuery<DeckForecastDto[], ApiError>({
    queryKey: [...libraryKey, "forecast", "decks", days] as const,
    queryFn: () => apiFetch<DeckForecastDto[]>(`/study/forecast/decks?days=${days}`),
    enabled,
  })
}

/**
 * One deck's retention day by day, always exactly `days` points and zero-filled for days with no
 * reviews. The service honours a ceiling of 90 whatever is asked for.
 *
 * A plain function rather than a hook: its callers fan out over every deck behind a single query
 * of their own, and a hook cannot be called in a loop.
 */
export function fetchRetentionTrend(deckId: string, days: number): Promise<RetentionTrendPointDto[]> {
  return apiFetch<RetentionTrendPointDto[]>(`/decks/${encodeURIComponent(deckId)}/retention-trend?days=${days}`)
}

/**
 * Card queries sit under their own deck key rather than nested inside the library
 * key, so renaming a deck does not refetch every card page. Declared here beside
 * the library key so a mutation can reach both without importing back from the
 * deck module.
 */
export const deckKey = (deckId: string) => ["flashcards", "deck", deckId] as const

function useLibraryMutation<TArgs, TResult = unknown>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  /** Keys outside the library that this mutation also invalidates. */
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
    // An open deck page reads its own summary, which is not under the library key,
    // so without this a rename or a new icon does not reach the header until the
    // page is left and reopened.
    ({ id }) => [[...deckKey(id), "summary"]],
  )
}

/** Moves a deck to the trash, with its cards, their schedules and their history intact. */
export function useDeleteDeck() {
  return useLibraryMutation((id: string) => apiFetch<TrashActionDto>(`/decks/${id}`, { method: "DELETE" }))
}

export function useMoveDeck() {
  return useLibraryMutation(({ id, ...body }: MoveDeckDto & { id: string }) =>
    apiSend(`/decks/${id}/move`, json(body)),
  )
}
