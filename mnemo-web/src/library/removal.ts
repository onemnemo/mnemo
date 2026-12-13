import { useDeleteDeck } from "@/flashcards/api"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { useDeleteMindmap } from "@/mindmap/api"
import { useDeleteNote } from "@/notes/api"
import { dialog } from "@/stores/dialog"
import type { TrashActionDto } from "@/trash/types"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteLibraryFolder } from "./api"
import type { TreeDragHandle } from "./tree/geometry"
import { hiddenKindCounts } from "./tree-model"
import { KIND_ORDER, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

const COUNT_KEYS: Record<LibraryKind, string> = {
  note: "Pages",
  deck: "Decks",
  map: "Maps",
}

interface LibraryScope {
  filter: LibraryFilter
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}

type Removed = Pick<LibraryFolder, "id" | "name">

// Asks before a delete that takes items the current filter hides.
function useConfirmHiddenKinds({ filter, folders, items }: LibraryScope) {
  const t = useT()
  const lt = (key: string, params?: Record<string, string | number>) => t("Library", key, params)

  return async (removed: readonly Removed[]): Promise<boolean> => {
    const hidden: Partial<Record<LibraryKind, number>> = {}
    for (const folder of removed) {
      const counts = hiddenKindCounts(folder.id, folders, items, filter)
      for (const kind of KIND_ORDER) hidden[kind] = (hidden[kind] ?? 0) + (counts[kind] ?? 0)
    }
    const parts = KIND_ORDER.filter((kind) => hidden[kind]).map((kind) =>
      tPlural(t, "Library", COUNT_KEYS[kind], hidden[kind] ?? 0),
    )
    if (parts.length === 0) return true
    const joined = parts.length === 2 ? lt("JoinTwo", { 0: parts[0], 1: parts[1] }) : parts[0]
    const single = removed.length === 1
    return dialog.confirm({
      title: lt(single ? "HoldsTitle" : "MoveToTrash"),
      message: single ? lt("HoldsMessage", { 0: removed[0].name, 1: joined }) : lt("HoldsManyMessage", { 0: joined }),
      confirmLabel: lt(single ? "DeleteFolder" : "MoveToTrash"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })
  }
}

export function useRemoveItems(scope: LibraryScope) {
  const undo = useUndoDelete()
  const confirmHidden = useConfirmHiddenKinds(scope)
  const deleteFolder = useDeleteLibraryFolder()
  const deleteNote = useDeleteNote()
  const deleteDeck = useDeleteDeck()
  const deleteMap = useDeleteMindmap()

  const removeOne = ({ kind, itemKind, id }: TreeDragHandle): Promise<TrashActionDto> => {
    if (kind === "folder") return deleteFolder.mutateAsync(id)
    if (itemKind === "deck") return deleteDeck.mutateAsync(id)
    return itemKind === "map" ? deleteMap.mutateAsync(id) : deleteNote.mutateAsync(id)
  }

  return async (handles: readonly TreeDragHandle[]): Promise<boolean> => {
    const folders = handles.filter((handle) => handle.kind === "folder").map(({ id, label }) => ({ id, name: label }))
    if (!(await confirmHidden(folders))) return false
    const done: TrashActionDto[] = []
    try {
      for (const handle of handles) done.push(await removeOne(handle))
    } catch {
      // The mutation reports the failure. What went before it can still be undone.
    }
    undo(done)
    return done.length > 0
  }
}

/** Resolves to whether the folder went to Trash. */
export function useRemoveFolder(scope: LibraryScope) {
  const removeItems = useRemoveItems(scope)
  return ({ id, name }: Removed) => removeItems([{ key: `folder:${id}`, kind: "folder", id, label: name }])
}
