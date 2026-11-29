import { folderSubtreeIds } from "./tree-model"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

export function subtreeItemIds(
  kind: LibraryKind,
  folderId: string,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): string[] {
  const inside = folderSubtreeIds(folderId, folders)
  return items.filter((item) => item.kind === kind && item.folderId !== null && inside.has(item.folderId)).map((item) => item.id)
}
