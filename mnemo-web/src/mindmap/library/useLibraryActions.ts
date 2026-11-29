import { useT } from "@/i18n/useT"
import {
  useApplyLibraryMove,
  useCreateLibraryFolder,
  useLibraryData,
  useRenameLibraryFolder,
} from "@/library/api"
import { useRemoveFolder } from "@/library/folder-removal"
import { exportFolderOf, importIntoFolder } from "@/library/transfer"
import type { LibraryFolder } from "@/library/types"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteMindmap, useDuplicateMindmap, useRenameMindmap } from "../api"
import { useLibraryView } from "./store"
import { useNewMap } from "./useNewMap"

export function useLibraryActions() {
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)

  const undo = useUndoDelete()
  const { newMap, pending: creating } = useNewMap()
  const rename = useRenameMindmap()
  const duplicate = useDuplicateMindmap()
  const remove = useDeleteMindmap()
  const { folders, items } = useLibraryData()
  const move = useApplyLibraryMove()
  const createLibraryFolder = useCreateLibraryFolder()
  const renameLibraryFolder = useRenameLibraryFolder()
  const removeLibraryFolder = useRemoveFolder({ filter: "map", folders, items })

  const folderId = useLibraryView((state) => state.folderId)
  const openFolder = useLibraryView((state) => state.openFolder)

  async function createFolder(parentId: string | null) {
    const name = await dialog.prompt({
      title: mm("CreateFolderTitle"),
      defaultValue: mm("NewFolderName"),
      placeholder: mm("NamePlaceholder"),
      confirmLabel: mm("Create"),
      cancelLabel: mm("Cancel"),
    })
    const trimmed = name?.trim()
    if (!trimmed) {
      return
    }
    await createLibraryFolder.mutateAsync({ name: trimmed, parentId })
  }

  return {
    busy:
      creating ||
      rename.isPending ||
      duplicate.isPending ||
      remove.isPending ||
      createLibraryFolder.isPending ||
      renameLibraryFolder.isPending ||
      move.isPending,

    createMapHere: () => newMap(folderId),

    createFolderHere: () => createFolder(folderId),

    async renameMap(id: string, current: string) {
      const title = await dialog.prompt({
        title: mm("Rename"),
        defaultValue: current,
        placeholder: mm("CreateMapNamePlaceholder"),
        confirmLabel: mm("Save"),
        cancelLabel: mm("Cancel"),
      })
      const trimmed = title?.trim()
      if (!trimmed || trimmed === current) {
        return
      }
      await rename.mutateAsync({ id, title: trimmed })
    },

    async duplicateMap(id: string) {
      await duplicate.mutateAsync({ id })
    },

    async deleteMap(id: string) {
      undo(await remove.mutateAsync(id))
    },

    importIntoFolder(folder: LibraryFolder) {
      importIntoFolder("map", folder, folders)
    },

    exportFolder(folder: LibraryFolder) {
      exportFolderOf("map", folder, folders, items)
    },

    async renameFolder(folder: LibraryFolder) {
      const name = await dialog.prompt({
        title: mm("RenameFolderTitle"),
        defaultValue: folder.name,
        placeholder: mm("NamePlaceholder"),
        confirmLabel: mm("Save"),
        cancelLabel: mm("Cancel"),
      })
      const trimmed = name?.trim()
      if (!trimmed || trimmed === folder.name) {
        return
      }
      await renameLibraryFolder.mutateAsync({ folder, name: trimmed })
    },

    async deleteFolder(folder: LibraryFolder, leaving: boolean) {
      const removed = await removeLibraryFolder(folder)
      if (removed && leaving) openFolder(folder.parentId)
    },

    async fileMap(id: string, target: string | null) {
      const current = items.find((item) => item.kind === "map" && item.id === id)
      if (!current || current.folderId === target) return
      try {
        await move.mutateAsync({ folderWrites: [], itemMoves: [{ kind: "map", id, folderId: target, order: 0 }] })
      } catch {
        toast.warning(t("Library", "MoveErrorTitle"), { description: t("Library", "MoveErrorMessage") })
      }
    },
  }
}

export type LibraryActions = ReturnType<typeof useLibraryActions>
