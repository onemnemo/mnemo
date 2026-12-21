import type { QueryClient } from "@tanstack/react-query"

import { apiFetch } from "@/api/client"
import type { NoteDto, NoteSummaryDto } from "@/api/types"
import { invalidateLibrary, libraryItemsKey } from "@/library/keys"
import type { LibraryItem } from "@/library/types"
import { invalidateNote, invalidateNoteLibrary, noteKey, noteListKey } from "@/notes/api"
import { syncNoteMetadata } from "@/notes/metadata-cache"

// More notes than this are read faster as the two whole lists.
const MAX_READS = 8

const lastRead = new Map<string, number>()
let reads = 0

function readAllLists(client: QueryClient, noteIds: readonly string[]): void {
  invalidateLibrary(client)
  void invalidateNoteLibrary(client)
  for (const noteId of noteIds) void invalidateNote(client, noteId)
}

/**
 * Writes one entry into a cached list. A list that is stale, or is being read and may predate the write,
 * is read again instead, since writing into it would mark it as fresh.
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
  // Keeps the list's own read time, so it still goes stale when it would have.
  client.setQueryData<T[]>(key, next, { updatedAt: state.dataUpdatedAt })
}

async function followOne(client: QueryClient, noteId: string): Promise<void> {
  const read = ++reads
  lastRead.set(noteId, read)
  try {
    const { content: _content, blocks: _blocks, ...summary } = await apiFetch<NoteDto>(`/notes/${encodeURIComponent(noteId)}`)
    // A later write to the same note reads it again, and its answer is the newer one.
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
    // An open page keeps the body it has and only takes the new title, icon and edit time.
    if (!syncNoteMetadata(client, noteListKey, noteKey(noteId), noteId)) void invalidateNote(client, noteId)
  } catch {
    if (lastRead.get(noteId) === read) readAllLists(client, [noteId])
  } finally {
    if (lastRead.get(noteId) === read) lastRead.delete(noteId)
  }
}

/** Drops the answer of a read already under way, because a write to the note has just been sent. */
export function supersedeRowNote(noteId: string): void {
  lastRead.set(noteId, ++reads)
}

/**
 * Brings the note list and the library up to date after rows were added or renamed. The lists hold every
 * note, so a few rows are read on their own and put into them.
 */
export function followRowNotes(client: QueryClient, noteIds: readonly string[]): void {
  if (noteIds.length > MAX_READS) readAllLists(client, noteIds)
  else for (const noteId of noteIds) void followOne(client, noteId)
}
