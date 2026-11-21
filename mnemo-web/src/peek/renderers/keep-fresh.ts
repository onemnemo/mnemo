import { matchQuery, type QueryClient } from "@tanstack/react-query"

import type { NoteDto, NoteSummaryDto } from "@/api/types"
import { noteKey, noteListKey } from "@/notes/api"

/** How long the cache has to stay quiet before the peek reads the note again. */
export const PEEK_SETTLE_MS = 1500

/** Calls `onStale` once the note cache has been quiet and holds a newer version than `loadedVer`. */
export function watchNoteVersion(
  client: QueryClient,
  noteId: string,
  loadedVer: () => number | undefined,
  onStale: () => void,
  settleMs: number = PEEK_SETTLE_MS,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined

  const check = () => {
    const shown = loadedVer()
    if (shown === undefined) return
    const fromNote = client.getQueryData<NoteDto>(noteKey(noteId))?.ver ?? 0
    const fromList = client.getQueryData<NoteSummaryDto[]>(noteListKey)?.find((n) => n.id === noteId)?.ver ?? 0
    if (Math.max(fromNote, fromList) > shown) onStale()
  }

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return
    if (event.action.type !== "success" && event.action.type !== "invalidate") return
    const query = event.query
    if (!matchQuery({ queryKey: noteKey(noteId), exact: true }, query) && !matchQuery({ queryKey: noteListKey, exact: true }, query)) return
    clearTimeout(timer)
    timer = setTimeout(check, settleMs)
  })

  return () => {
    unsubscribe()
    clearTimeout(timer)
  }
}
