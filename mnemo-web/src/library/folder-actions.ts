import { navigate } from "@/app/router"
import { useCreateDeck } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useNewMap } from "@/mindmap/library/useNewMap"
import { useCreateNote } from "@/notes/api"
import { dialog } from "@/stores/dialog"

import type { FolderActions } from "./LibraryRows"
import { subtreeItemIds } from "./subtree"
import { exportFolderOf, importIntoFolder } from "./transfer"
import type { LibraryFilter, LibraryFolder, LibraryItem, LibraryKind } from "./types"
import { KIND_ORDER } from "./types"

/** The kinds a tree shows: all three on Home, the one that is filtered to otherwise. */
export function kindsOf(filter: LibraryFilter): readonly LibraryKind[] {
  return filter === "all" ? KIND_ORDER : [filter]
}

/** What each folder row offers, bound to the data the tree holds. */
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

  const create = async (kind: LibraryKind, folderId: string) => {
    if (kind === "note") {
      const created = await createNote.mutateAsync({ folderId })
      if (created && typeof created === "object" && "id" in created) navigate("notes", String(created.id))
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
    if (created && typeof created === "object" && "id" in created) navigate("flashcard-deck", String(created.id))
  }

  return {
    kinds: kindsOf(filter),
    create: (kind, folderId) => void create(kind, folderId),
    importInto: (kind, folder) => importIntoFolder(kind, folder, folders),
    exportFrom: (kind, folder) => exportFolderOf(kind, folder, folders, items),
    hasItems: (kind, folderId) => subtreeItemIds(kind, folderId, folders, items).length > 0,
  }
}
