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

  const known = new Map(folders.map((folder) => [folder.id, folder]))
  const path: Crumb[] = []
  const seen = new Set<string>()
  let at = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  while (at && !seen.has(at)) {
    seen.add(at)
    const folder = known.get(at)
    if (!folder) break
    path.unshift({ label: folder.name, icon: "common/folder" })
    at = folder.parentId
  }

  return [root, ...path, { label: title?.trim() || untitled, editable: true }]
}

/** Folder names for a picker, with the whole path wherever two folders share a name. */
export function folderLabels(folders: readonly LibraryFolder[]): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const counts = new Map<string, number>()
  for (const folder of folders) counts.set(folder.name, (counts.get(folder.name) ?? 0) + 1)
  const pathOf = (folder: LibraryFolder): string => {
    const names: string[] = []
    const seen = new Set<string>()
    for (let at: LibraryFolder | undefined = folder; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      seen.add(at.id)
      names.unshift(at.name)
    }
    return names.join(" / ")
  }
  return new Map(folders.map((folder) => [folder.id, (counts.get(folder.name) ?? 0) > 1 ? pathOf(folder) : folder.name]))
}
