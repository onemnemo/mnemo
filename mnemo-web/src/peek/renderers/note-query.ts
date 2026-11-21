import { useQuery } from "@tanstack/react-query"

import { apiFetch, type ApiError } from "@/api/client"
import type { NoteDto } from "@/api/types"

/** The peek's own copy of a note, outside `["notes", ...]` so it never refetches over autosave's patch. */
export const peekNoteKey = (id: string, refresh: number) => ["peek", "note", id, refresh] as const

export function usePeekNoteQuery(id: string, refresh: number) {
  return useQuery<NoteDto, ApiError>({
    queryKey: peekNoteKey(id, refresh),
    queryFn: () => apiFetch<NoteDto>(`/notes/${id}`),
    staleTime: Infinity,
    // Nothing reads a superseded refresh, so it goes as soon as its renderer does.
    gcTime: 0,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    // A note that is gone will not come back on a retry.
    retry: (_count, error) => error.status !== 404,
  })
}
