import { navigate } from "@/app/router"
import { useCreateDeck } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useCreateMindmap } from "@/mindmap/api"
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
  const createMap = useCreateMindmap()

  const create = async (kind: LibraryKind, folderId: string) => {
    if (kind === "note") {
      const created = await createNote.mutateAsync({ folderId })
      if (created && typeof created === "object" && "id" in created) navigate("notes", String(created.id))
      return
    }
    const deck = kind === "deck"
    const value = await dialog.prompt({
      title: deck ? t("Flashcards", "NewDeck") : t("Mindmap", "CreateMapTitle"),
      defaultValue: deck ? t("Flashcards", "DefaultDeckName") : "",
      placeholder: deck ? t("Flashcards", "DeckNamePlaceholder") : t("Mindmap", "CreateMapNamePlaceholder"),
      confirmLabel: t("Common", "Create"),
      cancelLabel: t("Common", "Cancel"),
    })
    const name = value?.trim()
    if (!name) return
    if (deck) {
      const created = await createDeck.mutateAsync({ name, folderId, presetId: null })
      if (created && typeof created === "object" && "id" in created) navigate("flashcard-deck", String(created.id))
    } else {
      const created = await createMap.mutateAsync({ title: name, folderId })
      navigate("mindmap", created.id)
    }
  }

  return {
    kinds: kindsOf(filter),
    create: (kind, folderId) => void create(kind, folderId),
    importInto: (kind, folder) => importIntoFolder(kind, folder, folders),
    exportFrom: (kind, folder) => exportFolderOf(kind, folder, folders, items),
    hasItems: (kind, folderId) => subtreeItemIds(kind, folderId, folders, items).length > 0,
  }
}
