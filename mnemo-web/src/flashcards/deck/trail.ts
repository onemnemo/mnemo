import { folderChain } from "@/library/tree-model"
import type { LibraryFolder, LibraryItem } from "@/library/types"
import type { Crumb } from "@/nav/trail"

export function deckTrailCrumbs({
  deckId,
  name,
  folders,
  items,
}: {
  deckId: string
  name: string
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}): Crumb[] {
  const folderId = items.find((item) => item.kind === "deck" && item.id === deckId)?.folderId ?? null
  const path: Crumb[] = folderChain(folderId, folders).map((folder) => ({ label: folder.name }))
  return [...path, { label: name }]
}
