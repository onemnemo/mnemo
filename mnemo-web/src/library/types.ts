// Mirrors Mnemo.Host/Library/LibraryTreeEndpoints.cs LibraryFolderDto.
export interface LibraryFolder {
  id: string
  name: string
  parentId: string | null
  order: number
}

export type LibraryKind = "note" | "deck" | "map"

// Mirrors Mnemo.Host/Library/LibraryTreeEndpoints.cs LibraryItemDto.
export interface LibraryItem {
  id: string
  kind: LibraryKind
  title: string
  folderId: string | null
  order: number
  parentNoteId: string | null
  icon?: string | null
}

export type LibraryFilter = "all" | LibraryKind

export const KIND_ORDER: readonly LibraryKind[] = ["note", "deck", "map"]

export const KIND_ICON: Record<LibraryKind, string> = { note: "common/file-text", deck: "square-stack", map: "network" }
