import { folderChain } from "@/library/tree-model"
import type { LibraryFolder, LibraryItem } from "@/library/types"
import type { Crumb } from "@/nav/trail"

export function deckTrailCrumbs({
  deckId,
  name,
  folders,
  items,
  rootLabel,
}: {
  deckId: string
  name: string
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
  rootLabel: string
}): Crumb[] {
  const folderId = items.find((item) => item.kind === "deck" && item.id === deckId)?.folderId ?? null
  // The deck list shows every folder at once, so the root and the folders all lead back to it.
  const path: Crumb[] = folderChain(folderId, folders).map((folder) => ({ label: folder.name, href: "#/flashcards" }))
  return [{ label: rootLabel, href: "#/flashcards" }, ...path, { label: name }]
}
