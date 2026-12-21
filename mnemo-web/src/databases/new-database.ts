/** Makes databases: a page of its own from the New menus, and what the slash rows of a note ask for. */

import { ApiError } from "@/api/client"
import { queryClient } from "@/app/query-client"
import { navigate } from "@/app/router"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNoteLibrary } from "@/notes/api"
import { toast } from "@/stores/toast"

import { createDatabase, databaseListKey } from "./api"

/** Says why a create or a copy was refused, since nothing is inserted and the row or key would otherwise look dead. */
export function reportRefusal(error: unknown): void {
  const t = createTranslate(useI18nStore.getState().bundle)
  const code = error instanceof ApiError ? error.code : undefined
  toast.warning(code === "databases_sync_on" ? t("NotesEditor", "DatabaseSyncOnToast") : t("App", "MutationErrorTitle"))
}

export async function makeDatabase(options: Parameters<typeof createDatabase>[0]) {
  try {
    const created = await createDatabase(options)
    invalidateLibrary(queryClient)
    void queryClient.invalidateQueries({ queryKey: databaseListKey })
    // A page database is a note, so the note list is read again before anything asks for its title.
    if (options.placement === "page") await invalidateNoteLibrary(queryClient)
    else void invalidateNoteLibrary(queryClient)
    return created
  } catch (error) {
    reportRefusal(error)
    throw error
  }
}

/** Makes a database on a page of its own and opens it. A refusal has been shown, so nothing is thrown. */
export async function newDatabasePage(folderId: string | null): Promise<void> {
  const created = await makeDatabase({ placement: "page", folderId: folderId ?? undefined }).catch(() => null)
  if (created) navigate("notes", created.hostNoteId)
}
