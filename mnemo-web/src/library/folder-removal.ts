import { tPlural, type PluralKeys } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteLibraryFolder } from "./api"
import { hiddenKindCounts } from "./tree-model"
import { KIND_ORDER, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

const COUNT_KEYS: Record<LibraryKind, PluralKeys> = {
  note: { one: "PagesOne", many: "PagesMany" },
  deck: { one: "DecksOne", many: "DecksMany" },
  map: { one: "MapsOne", many: "MapsMany" },
}

/** Moves a folder to the trash, asking first when it also holds kinds the filter hides. */
export function useRemoveFolder({
  filter,
  folders,
  items,
}: {
  filter: LibraryFilter
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}) {
  const t = useT()
  const lt = (key: string, params?: Record<string, string | number>) => t("Library", key, params)
  const undo = useUndoDelete()
  const deleteFolder = useDeleteLibraryFolder()

  return async (folder: { id: string; name: string }): Promise<boolean> => {
    const hidden = hiddenKindCounts(folder.id, folders, items, filter)
    const parts = KIND_ORDER.filter((kind) => hidden[kind]).map((kind) =>
      tPlural(t, "Library", COUNT_KEYS[kind], hidden[kind] ?? 0),
    )
    if (parts.length > 0) {
      const joined = parts.length === 2 ? lt("JoinTwo", { 0: parts[0], 1: parts[1] }) : parts[0]
      const confirmed = await dialog.confirm({
        title: lt("HoldsTitle"),
        message: lt("HoldsMessage", { 0: folder.name, 1: joined }),
        confirmLabel: lt("DeleteFolder"),
        cancelLabel: t("Common", "Cancel"),
        destructive: true,
      })
      if (!confirmed) return false
    }
    undo(await deleteFolder.mutateAsync(folder.id))
    return true
  }
}
