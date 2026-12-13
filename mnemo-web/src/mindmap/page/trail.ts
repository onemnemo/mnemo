import { folderChain } from "@/library/tree-model"
import type { LibraryFolder, LibraryItem } from "@/library/types"
import type { Crumb } from "@/nav/trail"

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
  if (!mapId) return [{ label: rootLabel, icon: "network" }]

  const folderId = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  const path: Crumb[] = folderChain(folderId, folders).map((folder) => ({ label: folder.name }))

  return [...path, { label: title?.trim() || untitled, editable: true }]
}
