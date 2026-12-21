import type { QueryClient } from "@tanstack/react-query"

import { apiFetch } from "@/api/client"
import type { NoteDto, NoteSummaryDto } from "@/api/types"
import { invalidateLibrary, libraryItemsKey } from "@/library/keys"
import type { LibraryItem } from "@/library/types"
import { invalidateNote, invalidateNoteLibrary, noteKey, noteListKey } from "@/notes/api"
import { syncNoteMetadata } from "@/notes/metadata-cache"

// Above this many notes, refetching the two whole lists is faster.
const MAX_READS = 8

const lastRead = new Map<string, number>()
let reads = 0

function readAllLists(client: QueryClient, noteIds: readonly string[]): void {
  invalidateLibrary(client)
  void invalidateNoteLibrary(client)
  for (const noteId of noteIds) void invalidateNote(client, noteId)
}

/**
 * Writes one entry into a cached list. Refetches instead if the list is stale or a fetch is running,
 * because writing into it would mark it as fresh.
 */
function putInList<T extends { id: string }>(client: QueryClient, key: readonly unknown[], entry: T, isSame: (other: T) => boolean): void {
  const state = client.getQueryState<T[]>(key)
  if (!state) return
  if (state.data === undefined || state.isInvalidated || state.fetchStatus !== "idle") {
    void client.invalidateQueries({ queryKey: key, exact: true })
    return
  }
  const at = state.data.findIndex(isSame)
  const next = at === -1 ? [...state.data, entry] : state.data.with(at, entry)
  // Keeps the original fetch time so the list still goes stale on schedule.
  client.setQueryData<T[]>(key, next, { updatedAt: state.dataUpdatedAt })
}

async function followOne(client: QueryClient, noteId: string): Promise<void> {
  const read = ++reads
  lastRead.set(noteId, read)
  try {
    const { content: _content, blocks: _blocks, ...summary } = await apiFetch<NoteDto>(`/notes/${encodeURIComponent(noteId)}`)
    // A later write to this note makes this answer outdated.
    if (lastRead.get(noteId) !== read) return
    putInList<NoteSummaryDto>(client, noteListKey, summary, (note) => note.id === noteId)
    const item: LibraryItem = {
      id: noteId,
      kind: "note",
      title: summary.title,
      folderId: summary.folderId,
      order: summary.order,
      parentNoteId: summary.parentNoteId,
      icon: summary.emoji,
      databaseId: summary.databaseId,
      pageDatabaseId: summary.pageDatabaseId,
    }
    putInList<LibraryItem>(client, libraryItemsKey, item, (other) => other.kind === "note" && other.id === noteId)
    // An open page keeps its body. Only the title, icon and edit time are updated.
    if (!syncNoteMetadata(client, noteListKey, noteKey(noteId), noteId)) void invalidateNote(client, noteId)
  } catch {
    if (lastRead.get(noteId) === read) readAllLists(client, [noteId])
  } finally {
    if (lastRead.get(noteId) === read) lastRead.delete(noteId)
  }
}

/** Call after sending a write to the note. A read already in flight is then ignored. */
export function supersedeRowNote(noteId: string): void {
  lastRead.set(noteId, ++reads)
}

/** Updates the note list and library after rows are added or renamed. */
export function followRowNotes(client: QueryClient, noteIds: readonly string[]): void {
  if (noteIds.length > MAX_READS) readAllLists(client, noteIds)
  else for (const noteId of noteIds) void followOne(client, noteId)
}
