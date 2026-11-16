import { useState } from "react"

import { navigate } from "@/app/router"
import { useT } from "@/i18n/useT"
import {
  useApplyLibraryMove,
  useCreateLibraryFolder,
  useLibraryData,
  useRenameLibraryFolder,
} from "@/library/api"
import { useRemoveFolder } from "@/library/folder-removal"
import { exportFolderOf, importIntoFolder } from "@/library/transfer"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { useUndoDelete } from "@/trash/undo"

import { useCreateMindmap, useDeleteMindmap, useDuplicateMindmap, useRenameMindmap } from "../api"
import type { MindmapFolder } from "../model/document"
import { useLibraryView } from "./store"

/**
 * The library's verbs, in one place because the grid and the list offer the same ones and a card and
 * a row must not disagree about what "delete" asks first.
 *
 * Each verb owns whatever it has to ask or offer afterwards. A menu item that opens a dialog and a
 * menu item that acts immediately look identical, so the decision belongs with the action rather
 * than with whichever surface happened to render the row.
 */
export function useLibraryActions() {
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)

  const undo = useUndoDelete()
  const create = useCreateMindmap()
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

  // Held here rather than in the header, because three surfaces offer "new map" and all three have
  // to raise the same dialog.
  const [creating, setCreating] = useState(false)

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
    /** True while any of them is in flight, which is what disables the New button. */
    busy:
      create.isPending ||
      rename.isPending ||
      duplicate.isPending ||
      remove.isPending ||
      createLibraryFolder.isPending ||
      renameLibraryFolder.isPending ||
      move.isPending,

    /** Whether the new-map dialog is up. The route mounts it; every "new map" control opens it. */
    creating,

    createMapHere: () => setCreating(true),

    cancelCreate: () => setCreating(false),

    /**
     * Creates in the folder on screen and opens it, because a map made from the gallery is a map
     * somebody is about to draw on. Landing back on the gallery would cost a second click every time.
     */
    async confirmCreate(title: string, templateId: string | null) {
      const document = await create.mutateAsync({ title, templateId: templateId ?? undefined, folderId })
      setCreating(false)
      navigate("mindmap", document.id)
    },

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

    importIntoFolder(folder: MindmapFolder) {
      const full = folders.find((candidate) => candidate.id === folder.id)
      if (full) importIntoFolder("map", full, folders)
    },

    exportFolder(folder: MindmapFolder) {
      const full = folders.find((candidate) => candidate.id === folder.id)
      if (full) exportFolderOf("map", full, folders, items)
    },

    async renameFolder(folder: MindmapFolder) {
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
      const full = folders.find((candidate) => candidate.id === folder.id)
      if (full) await renameLibraryFolder.mutateAsync({ folder: full, name: trimmed })
    },

    async deleteFolder(folder: MindmapFolder, leaving: boolean) {
      // Walk out of the folder being deleted once it is gone, so the view never shows a dead folder.
      const removed = await removeLibraryFolder(folder)
      if (removed && leaving) openFolder(folder.parentId ?? null)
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
