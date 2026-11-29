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
