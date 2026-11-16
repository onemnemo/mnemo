import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

/** Every folder id under one, itself included. A cycle in stored data cannot loop it. */
export function subtreeFolderIds(folderId: string, folders: readonly LibraryFolder[]): Set<string> {
  const seen = new Set<string>()
  const pending = [folderId]
  while (pending.length > 0) {
    const id = pending.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    for (const folder of folders) if (folder.parentId === id) pending.push(folder.id)
  }
  return seen
}

export function subtreeItemIds(
  kind: LibraryKind,
  folderId: string,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): string[] {
  const inside = subtreeFolderIds(folderId, folders)
  return items.filter((item) => item.kind === kind && item.folderId !== null && inside.has(item.folderId)).map((item) => item.id)
}
