// Database services for note blocks. The block module uses these and never imports the database api.

import { isMissing } from "@/api/client"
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
import { requireSavedNotes } from "@/notes/save/before-mutation"
import { dialog } from "@/stores/dialog"
import { invalidateTrash } from "@/trash/api"
import type { TrashActionDto } from "@/trash/types"
import { offerUndoDelete } from "@/trash/undo"

import { duplicateDatabase, fetchDatabase, fetchDatabaseRowsPage, trashDatabase } from "./api"
import { markFresh } from "./fresh"
import { decodeSchema } from "./model/schema"
import { makeDatabase, reportRefusal } from "./new-database"
import { DatabaseView } from "./table/DatabaseView"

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

/** Only this many rows are read. A database with more rows counts as having content. */
const FEW_ROWS = 25

/** The title if deleting would lose content. Null if not, or if the database lives in another note. */
async function titleOfLoss(databaseId: string, hostNoteId: string): Promise<string | null> {
  try {
    const database = await fetchDatabase(databaseId)
    if (database.hostNoteId !== hostNoteId) return null
    const title = database.title.trim() || translate()("NotesEditor", "DatabaseUntitled")
    const { properties } = decodeSchema({ properties: database.properties, views: [] })
    // A property from a newer version counts as content.
    if (properties.some((property) => property.kind === "raw" || (property.item.deleted !== true && property.item.type !== "title"))) return title
    const { rows, total } = await fetchDatabaseRowsPage(databaseId, FEW_ROWS)
    const blank = total <= rows.length && rows.every((row) => row.title.trim() === "" && Object.keys(row.values).length === 0)
    if (!blank) return title
    return (await rowPagesWritten(rows.map((row) => row.noteId))) ? title : null
  } catch (error) {
    return isMissing(error) ? null : translate()("NotesEditor", "DatabaseUntitled")
  }
}

/** Checks the note list for text, emoji, cover or tags on the row pages. Returns true if the list cannot be read. */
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

/** Null if the database no longer exists. */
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
    await requireSavedNotes(hostNoteId).catch(reportRefusal)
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
      try {
        await requireSavedNotes({ noteIds: [hostNoteId], databaseIds })
      } catch (error) {
        reportRefusal(error)
        blocks.putBack()
        return
      }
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
      // The user may have undone during the trash calls. Save the note again in that case.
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
          // The block may have been cut or added there without that note being saved yet.
          await requireSavedNotes(database.hostNoteId)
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
        await requireSavedNotes({ noteIds: [hostNoteId], databaseIds })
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
