// The databases part of the editor services: what a database block draws, and what the slash rows
// create. The block module takes these through the services handle and never imports the api itself.

import { ApiError } from "@/api/client"
import type { DatabaseDto } from "@/api/types"
import { queryClient } from "@/app/query-client"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNoteLibrary, readNoteListOnce } from "@/notes/api"
import type {
  DatabaseBlockServices,
  DatabaseCreateServices,
  DatabaseReadServices,
} from "@/notes/editor/registry/types"
import { saveOpenNote } from "@/notes/save/open-note"
import { dialog } from "@/stores/dialog"
import { invalidateTrash } from "@/trash/api"
import type { TrashActionDto } from "@/trash/types"
import { offerUndoDelete } from "@/trash/undo"

import { duplicateDatabase, fetchDatabase, fetchDatabaseRowsPage, trashDatabase } from "./api"
import { markFresh } from "./fresh"
import { decodeSchema } from "./model/schema"
import { makeDatabase, reportRefusal } from "./new-database"
import { DatabaseView } from "./table/DatabaseView"

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

export const databaseReadServices: DatabaseReadServices = { View: DatabaseView }

const translate = () => createTranslate(useI18nStore.getState().bundle)

export function createDatabaseCreateServices(hostNoteId: string): DatabaseCreateServices {
  return {
    createInline: async () => {
      const id = (await makeDatabase({ placement: "inline", hostNoteId })).database.id
      markFresh(id)
      return id
    },
    createPage: async () => (await makeDatabase({ placement: "page", parentNoteId: hostNoteId })).hostNoteId,
  }
}

/** The rows that are read to tell whether a database holds anything. One with more than this does. */
const FEW_ROWS = 25

/** The title of a database a delete would take, or null when it holds nothing or lives in another note. */
async function titleOfLoss(databaseId: string, hostNoteId: string): Promise<string | null> {
  try {
    const database = await fetchDatabase(databaseId)
    if (database.hostNoteId !== hostNoteId) return null
    const title = database.title.trim() || translate()("NotesEditor", "DatabaseUntitled")
    const { properties } = decodeSchema({ properties: database.properties, views: [] })
    // A property only a newer build can read counts as content.
    if (properties.some((property) => property.kind === "raw" || (property.item.deleted !== true && property.item.type !== "title"))) return title
    const { rows, total } = await fetchDatabaseRowsPage(databaseId, FEW_ROWS)
    const blank = total <= rows.length && rows.every((row) => row.title.trim() === "" && Object.keys(row.values).length === 0)
    if (!blank) return title
    return (await rowPagesWritten(rows.map((row) => row.noteId))) ? title : null
  } catch (error) {
    return isMissing(error) ? null : translate()("NotesEditor", "DatabaseUntitled")
  }
}

/** Whether any of the row pages holds text, an emoji, a cover or tags, by the note list. True when the list cannot be read, so the delete asks first. */
async function rowPagesWritten(noteIds: readonly string[]): Promise<boolean> {
  try {
    const ids = new Set(noteIds)
    return (await readNoteListOnce()).some(
      (note) => ids.has(note.id) && (note.isEmpty === false || Boolean(note.emoji) || Boolean(note.cover) || note.tags.length > 0),
    )
  } catch {
    return true
  }
}

/** A database, or null when it no longer exists. */
async function findDatabase(databaseId: string): Promise<DatabaseDto | null> {
  try {
    return await fetchDatabase(databaseId)
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

export function createDatabaseBlockServices(hostNoteId: string): DatabaseBlockServices {
  const refresh = () => invalidateTrash(queryClient)
  const returned = async () => {
    await saveOpenNote(hostNoteId)
    refresh()
  }

  return {
    returned,

    async confirmDelete(databaseIds) {
      const titles = (await Promise.all(databaseIds.map((id) => titleOfLoss(id, hostNoteId)))).filter((title) => title !== null)
      if (titles.length === 0) return true
      const t = translate()
      const one = titles.length === 1
      return dialog.confirm({
        title: one
          ? t("NotesEditor", "DatabaseDeleteTitle", { name: titles[0] })
          : t("NotesEditor", "DatabasesDeleteTitle", { count: titles.length }),
        message: t("NotesEditor", one ? "DatabaseDeleteBody" : "DatabasesDeleteBody"),
        confirmLabel: t("NotesEditor", "DatabaseRowTrash"),
        cancelLabel: t("Common", "Cancel"),
        destructive: true,
      })
    },

    async moveToTrash(databaseIds, blocks) {
      await saveOpenNote(hostNoteId)
      const taken = new Map<string, TrashActionDto>()
      for (const id of databaseIds) {
        if (blocks.isBack(id)) continue
        try {
          taken.set(id, await trashDatabase(id))
        } catch (error) {
          if (isMissing(error)) continue
          reportRefusal(error)
          if (blocks.putBack()) return
          break
        }
      }
      // An undo while the databases were on their way has to win, so the note is saved once more behind them.
      if (databaseIds.some(blocks.isBack)) await returned()
      const gone = [...taken].filter(([id]) => !blocks.isBack(id)).map(([, action]) => action)
      offerUndoDelete(translate(), refresh, gone, blocks.putBack)
    },

    async shownElsewhere(databaseIds) {
      try {
        const shown = new Set<string>()
        for (const id of databaseIds) {
          const database = await findDatabase(id)
          if (!database || database.hostNoteId === hostNoteId) continue
          // The block may have been cut or added there, and that note not saved yet.
          await saveOpenNote(database.hostNoteId)
          const stored = await findDatabase(id)
          if (stored?.isLive && stored.hostNoteId !== hostNoteId) shown.add(id)
        }
        return shown
      } catch (error) {
        reportRefusal(error)
        throw error
      }
    },

    async copy(databaseIds) {
      try {
        const copies = new Map<string, string>()
        for (const id of databaseIds) {
          copies.set(
            id,
            await duplicateDatabase(id, hostNoteId).catch((error: unknown) => {
              if (isMissing(error)) return id
              throw error
            }),
          )
        }
        invalidateLibrary(queryClient)
        void invalidateNoteLibrary(queryClient)
        return copies
      } catch (error) {
        reportRefusal(error)
        throw error
      }
    },
  }
}
