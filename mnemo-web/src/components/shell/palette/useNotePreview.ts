import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { noteQueryOptions } from "@/notes/api"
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

/** The first lines of a note, fetched once the highlight rests on it. */
export function useNotePreview(noteId: string | null): NotePreview {
  const settled = useSettled(noteId, NOTE_DEBOUNCE_MS)
  // The editor's cache entry for the note. Autosave patches it, so an entry that exists is current and is never refetched here.
  const query = useQuery({
    ...noteQueryOptions(settled ?? undefined),
    staleTime: Infinity,
    retry: false,
    select: (note) => noteLines(note.blocks).join("\n\n"),
  })
  if (settled === null || settled !== noteId) return { status: "loading" }
  if (query.isError) return { status: "error" }
  if (!query.isSuccess) return { status: "loading" }
  return query.data ? { status: "ready", text: query.data } : { status: "empty" }
}
