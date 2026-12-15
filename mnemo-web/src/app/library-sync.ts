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

// Refetches lists after a write from elsewhere. The echo of this window's own writes is skipped.
export function installLibrarySync(client: QueryClient): () => void {
  const offLibrary = onAppEvent(EventType.LibraryChanged, (event: AppEvent) => {
    const notice = event.data as LibraryChangedEventData
    if (isOwnBurst(notice)) return

    // Databases are not in the shared tree or the note library. Only the queries of the changed ones are refetched.
    if (notice.scope === "databases") {
      if (!notice.databaseIds) {
        void client.invalidateQueries({ queryKey: databasesKey })
        return
      }
      void client.invalidateQueries({ queryKey: databaseListKey })
      for (const id of notice.databaseIds) void invalidateDatabase(client, id)
      return
    }

    // The shared tree lists every module's items. Any scope refetches it.
    if (notice.scope === "library") refreshAfterFolderWrite(client)
    else invalidateLibrary(client)
    if (notice.scope === "notes") void invalidateNoteLibrary(client)
    else if (notice.scope === "flashcards") void invalidateFlashcardLibrary(client)
  })

  // A cached note that is not open may be old and is dropped. An open note is updated by its editor.
  const offNote = onAppEvent(EventType.NoteChanged, (event: AppEvent) => {
    const notice = event.data as NoteChangedEventData
    if (isOwnOrigin(notice.origin)) return

    dropIdleNote(client, notice.noteId)
  })

  // Notices may have been lost while the stream was down. Everything shown is refetched.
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
