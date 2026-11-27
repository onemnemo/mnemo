/** Mirrors Mnemo.Host/Library/LibraryTreeEndpoints.cs LibraryFolderDto. */
export interface LibraryFolder {
  id: string
  name: string
  parentId: string | null
  order: number
}

export type LibraryKind = "note" | "deck" | "map"

/** Mirrors Mnemo.Host/Library/LibraryTreeEndpoints.cs LibraryItemDto. Only pages carry a parent page. */
export interface LibraryItem {
  id: string
  kind: LibraryKind
  title: string
  folderId: string | null
  order: number
  parentNoteId: string | null
  /** The page emoji. Only notes carry one. */
  icon?: string | null
}

/** What the tree shows: everything, or one kind of item. */
export type LibraryFilter = "all" | LibraryKind

/** The sibling order of kinds inside a folder. */
export const KIND_ORDER: readonly LibraryKind[] = ["note", "deck", "map"]

/** The icon of each kind on a kind row and on the drag ghost. */
export const KIND_ICON: Record<LibraryKind, string> = { note: "common/file-text", deck: "square-stack", map: "network" }
