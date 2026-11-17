import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { apiFetch } from "@/api/client"
import type { NoteDto } from "@/api/types"
import { noteLines } from "@/search/note-text"

export const NOTE_DEBOUNCE_MS = 150

export type NotePreview = { status: "loading" | "error" | "empty" } | { status: "ready"; text: string }

// Starts at null, so a row has to rest for the whole delay before its note is fetched.
function useSettled<T>(value: T, ms: number): T | null {
  const [settled, setSettled] = useState<T | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** The first lines of a note, fetched once the highlight rests on it. The cache cancels a request nobody waits for. */
export function useNotePreview(noteId: string | null): NotePreview {
  const settled = useSettled(noteId, NOTE_DEBOUNCE_MS)
  const query = useQuery({
    queryKey: ["palette", "note", settled],
    queryFn: ({ signal }) => apiFetch<NoteDto>(`/notes/${settled}`, { signal }),
    enabled: settled !== null,
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
    select: (note) => noteLines(note.blocks).join("\n\n"),
  })
  if (settled === null || settled !== noteId) return { status: "loading" }
  if (query.isError) return { status: "error" }
  if (!query.isSuccess) return { status: "loading" }
  return query.data ? { status: "ready", text: query.data } : { status: "empty" }
}
