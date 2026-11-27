import { folderSubtreeIds } from "./tree-model"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

/** The ids of every item of one kind in a folder or below it. */
export function subtreeItemIds(
  kind: LibraryKind,
  folderId: string,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): string[] {
  const inside = folderSubtreeIds(folderId, folders)
  return items.filter((item) => item.kind === kind && item.folderId !== null && inside.has(item.folderId)).map((item) => item.id)
}
