import type { QueryClient } from "@tanstack/react-query"

import { isOwnBurst, isOwnOrigin } from "@/events/origin"
import { onAppEvent } from "@/events/subscribers"
import {
  EventType,
  type AppEvent,
  type LibraryChangedEventData,
  type NoteChangedEventData,
} from "@/events/types"
import { databaseListKey, databasesKey, invalidateDatabase } from "@/databases/api"
import { invalidateFlashcardLibrary } from "@/flashcards/api"
import { refreshAfterFolderWrite } from "@/library/api"
import { invalidateLibrary } from "@/library/keys"
import { dropAllIdleNotes, dropIdleNote, invalidateNoteLibrary } from "@/notes/api"

// Refetches the tree and flashcard lists for writes from elsewhere; this window's own echo is skipped.
export function installLibrarySync(client: QueryClient): () => void {
  const offLibrary = onAppEvent(EventType.LibraryChanged, (event: AppEvent) => {
    const notice = event.data as LibraryChangedEventData
    if (isOwnBurst(notice)) return

    // Databases are not in the shared tree or the note library, so only the queries of the changed ones are read again.
    if (notice.scope === "databases") {
      if (!notice.databaseIds) {
        void client.invalidateQueries({ queryKey: databasesKey })
        return
      }
      void client.invalidateQueries({ queryKey: databaseListKey })
      for (const id of notice.databaseIds) void invalidateDatabase(client, id)
      return
    }

    // The shared tree lists every module's items, so it is read again for any scope.
    if (notice.scope === "library") refreshAfterFolderWrite(client)
    else invalidateLibrary(client)
    if (notice.scope === "notes") void invalidateNoteLibrary(client)
    else if (notice.scope === "flashcards") void invalidateFlashcardLibrary(client)
  })

  // A note nobody has open keeps no copy that could now be old. An open one is its editor's to handle.
  const offNote = onAppEvent(EventType.NoteChanged, (event: AppEvent) => {
    const notice = event.data as NoteChangedEventData
    if (isOwnOrigin(notice.origin)) return

    dropIdleNote(client, notice.noteId)
  })

  // Notices may have been lost while the stream was down, so everything shown is read again.
  const offReconnect = onAppEvent(EventType.Reconnected, () => {
    dropAllIdleNotes(client)
    void invalidateNoteLibrary(client)
    void invalidateFlashcardLibrary(client)
    refreshAfterFolderWrite(client)
    void client.invalidateQueries({ queryKey: databasesKey })
  })

  return () => {
    offLibrary()
    offNote()
    offReconnect()
  }
}
