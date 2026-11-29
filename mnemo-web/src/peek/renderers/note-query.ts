import { useQuery } from "@tanstack/react-query"

import { apiFetch, type ApiError } from "@/api/client"
import type { NoteDto } from "@/api/types"

// Outside the notes key so it never refetches over an autosave patch.
export const peekNoteKey = (id: string, refresh: number) => ["peek", "note", id, refresh] as const

export function usePeekNoteQuery(id: string, refresh: number) {
  return useQuery<NoteDto, ApiError>({
    queryKey: peekNoteKey(id, refresh),
    queryFn: () => apiFetch<NoteDto>(`/notes/${id}`),
    staleTime: Infinity,
    // Nothing reads a superseded refresh so it is dropped at once.
    gcTime: 0,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    // A note that is gone will not come back on a retry.
    retry: (_count, error) => error.status !== 404,
  })
}
