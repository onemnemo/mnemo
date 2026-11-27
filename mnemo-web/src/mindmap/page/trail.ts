import { folderChain } from "@/library/tree-model"
import type { LibraryFolder, LibraryItem } from "@/library/types"
import type { Crumb } from "@/nav/trail"

/** The module, the folders down to the map, then the map, whose crumb renames in place. */
export function mapTrailCrumbs({
  mapId,
  title,
  folders,
  items,
  rootLabel,
  untitled,
}: {
  mapId: string | undefined
  title: string | undefined
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
  rootLabel: string
  untitled: string
}): Crumb[] {
  const root: Crumb = { label: rootLabel, icon: "network", href: "#/mindmap" }
  if (!mapId) return [root]

  const folderId = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  const path: Crumb[] = folderChain(folderId, folders).map((folder) => ({ label: folder.name, icon: "common/folder" }))

  return [root, ...path, { label: title?.trim() || untitled, editable: true }]
}

/** Folder names for a picker, with the whole path wherever two folders share a name. */
export function folderLabels(folders: readonly LibraryFolder[]): Map<string, string> {
  const counts = new Map<string, number>()
  for (const folder of folders) counts.set(folder.name, (counts.get(folder.name) ?? 0) + 1)
  const pathOf = (folder: LibraryFolder): string =>
    folderChain(folder.id, folders)
      .map((link) => link.name)
      .join(" / ")
  return new Map(folders.map((folder) => [folder.id, (counts.get(folder.name) ?? 0) > 1 ? pathOf(folder) : folder.name]))
}
