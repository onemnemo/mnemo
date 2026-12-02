// The databases part of the editor services: what a database block reads, and what the slash rows
// create. The block module takes these through the services handle and never imports the api itself.

import { ApiError } from "@/api/client"
import { queryClient } from "@/app/query-client"
import { EventType, type LibraryChangedEventData, type NoteChangedEventData } from "@/events/types"
import { onAppEvent } from "@/events/subscribers"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNoteLibrary } from "@/notes/api"
import type {
  DatabaseCreateServices,
  DatabaseReadServices,
  DatabaseSnapshot,
  DatabaseViewSummary,
} from "@/notes/editor/registry/types"
import { getSettingValue } from "@/settings/store"
import { toast } from "@/stores/toast"

import { createDatabase, databaseListKey, databaseQueryOptions, databaseRowsPageQueryOptions } from "./api"

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

/** The host sends each stored view as it was stored, so one that is not an object with an id is left out. */
function readViews(views: readonly unknown[]): DatabaseViewSummary[] {
  const read: DatabaseViewSummary[] = []
  const seen = new Set<string>()
  for (const view of views) {
    if (typeof view !== "object" || view === null || !("id" in view) || typeof view.id !== "string") continue
    if (seen.has(view.id)) continue
    seen.add(view.id)
    read.push({
      id: view.id,
      name: "name" in view && typeof view.name === "string" ? view.name : "",
      layout: "layout" in view && typeof view.layout === "string" ? view.layout : "",
    })
  }
  return read
}

export const databaseReadServices: DatabaseReadServices = {
  async get(databaseId) {
    try {
      // Always read again, and let a read already under way answer the other blocks that ask for the
      // same database. A failed read is the block's to show, so it is not retried here.
      const dto = await queryClient.fetchQuery({ ...databaseQueryOptions(databaseId), staleTime: 0, retry: false })
      const snapshot: DatabaseSnapshot = {
        id: dto.id,
        title: dto.title,
        placement: dto.placement,
        views: readViews(dto.views),
      }
      return snapshot
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  },

  async firstRows(databaseId, limit) {
    try {
      const page = await queryClient.fetchQuery({
        ...databaseRowsPageQueryOptions(databaseId, limit),
        staleTime: 0,
        retry: false,
      })
      return { rows: page.rows.map((row) => ({ noteId: row.noteId, title: row.title })), total: page.total }
    } catch (error) {
      // A database that is gone has no rows. `get` reports it as missing, which is what the block shows.
      if (isMissing(error)) return { rows: [], total: 0 }
      throw error
    }
  },

  subscribe(listener, isShown) {
    // A row's title is its note's title, so a rename or a trashed row note arrives as a note notice.
    // Every note save sends a library notice for the notes scope, so only the shown rows are listened for.
    // A reconnect may have dropped notices, so it reads again like a change does.
    const offChange = onAppEvent(EventType.LibraryChanged, (event) => {
      const { scope } = event.data as LibraryChangedEventData
      if (scope === "databases") listener()
    })
    const offNote = onAppEvent(EventType.NoteChanged, (event) => {
      const { noteId } = event.data as NoteChangedEventData
      if (isShown(noteId)) listener()
    })
    const offReconnect = onAppEvent(EventType.Reconnected, listener)
    return () => {
      offChange()
      offNote()
      offReconnect()
    }
  },
}

function translate(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)("NotesEditor", key)
}

/** Says why a create was refused, since the row that asked inserts nothing and would otherwise look dead. */
function reportRefusal(error: unknown): void {
  const code = error instanceof ApiError ? error.code : undefined
  if (code === "databases_creation_off") toast.warning(translate("DatabaseCreationOffToast"))
  else if (code === "databases_sync_on") toast.warning(translate("DatabaseSyncOnToast"))
  else toast.warning(createTranslate(useI18nStore.getState().bundle)("App", "MutationErrorTitle"))
}

export function createDatabaseCreateServices(hostNoteId: string): DatabaseCreateServices {
  async function make(options: Parameters<typeof createDatabase>[0]) {
    try {
      const created = await createDatabase(options)
      invalidateLibrary(queryClient)
      void queryClient.invalidateQueries({ queryKey: databaseListKey })
      // A page database is a note, so the note list is read again before the page block asks for its title.
      if (options.placement === "page") await invalidateNoteLibrary(queryClient)
      else void invalidateNoteLibrary(queryClient)
      return created
    } catch (error) {
      reportRefusal(error)
      throw error
    }
  }

  return {
    creationAllowed: () => getSettingValue("App.DeveloperMode", false),
    createInline: async () => (await make({ placement: "inline", hostNoteId })).database.id,
    createPage: async () => (await make({ placement: "page", parentNoteId: hostNoteId })).hostNoteId,
  }
}
