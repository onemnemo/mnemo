import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { noteQueryOptions } from "@/notes/api"
import { noteLines } from "@/search/note-text"

export const NOTE_DEBOUNCE_MS = 150

export type NotePreview = { status: "loading" | "error" | "empty" } | { status: "ready"; text: string }

function useSettled<T>(value: T, ms: number): T | null {
  const [settled, setSettled] = useState<T | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return settled
}

export function useNotePreview(noteId: string | null): NotePreview {
  const settled = useSettled(noteId, NOTE_DEBOUNCE_MS)
  // Autosave patches the editor's cache entry so an existing entry is current.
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
