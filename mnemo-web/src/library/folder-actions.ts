import { navigate } from "@/app/router"
import { newDatabasePage } from "@/databases/new-database"
import { useCreateDeck } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useNewMap } from "@/mindmap/library/useNewMap"
import { useCreateNote } from "@/notes/api"
import { dialog } from "@/stores/dialog"

import { subtreeItemIds } from "./subtree"
import { exportFolderOf, importAllIntoFolder, importIntoFolder } from "./transfer"
import type { LibraryFilter, LibraryFolder, LibraryItem, LibraryKind, NewKind } from "./types"
import { filterKinds } from "./types"

export interface FolderActions {
  kinds: readonly LibraryKind[]
  create: (kind: NewKind, folderId: string | null) => void
  importInto: (kind: LibraryKind, folder: LibraryFolder) => void
  /** One import for every kind. Used where the folder shows more than one. */
  importAll: (folder: LibraryFolder) => void
  exportFrom: (kind: LibraryKind, folder: LibraryFolder) => void
  hasItems: (kind: LibraryKind, folderId: string) => boolean
}

export function useFolderActions({
  filter,
  folders,
  items,
}: {
  filter: LibraryFilter
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}): FolderActions {
  const t = useT()
  const createNote = useCreateNote()
  const createDeck = useCreateDeck()
  const { newMap } = useNewMap()

  const create = async (kind: NewKind, folderId: string | null) => {
    if (kind === "note") {
      const created = await createNote.mutateAsync({ folderId })
      navigate("notes", created.id)
      return
    }
    if (kind === "database") {
      await newDatabasePage(folderId)
      return
    }
    if (kind === "map") {
      await newMap(folderId)
      return
    }
    const value = await dialog.prompt({
      title: t("Flashcards", "NewDeck"),
      defaultValue: t("Flashcards", "DefaultDeckName"),
      placeholder: t("Flashcards", "DeckNamePlaceholder"),
      confirmLabel: t("Common", "Create"),
      cancelLabel: t("Common", "Cancel"),
    })
    const name = value?.trim()
    if (!name) return
    const created = await createDeck.mutateAsync({ name, folderId, presetId: null })
    navigate("flashcard-deck", created.id)
  }

  return {
    kinds: filterKinds(filter),
    create: (kind, folderId) => void create(kind, folderId),
    importInto: (kind, folder) => importIntoFolder(kind, folder, folders),
    importAll: (folder) => importAllIntoFolder(folder, folders),
    exportFrom: (kind, folder) => exportFolderOf(kind, folder, folders, items),
    hasItems: (kind, folderId) => subtreeItemIds(kind, folderId, folders, items).length > 0,
  }
}
