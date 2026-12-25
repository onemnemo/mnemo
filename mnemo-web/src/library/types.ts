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
  isEmpty?: boolean
  /** The database a note is a row of. Absent for any other item. Read an absent value as null. */
  databaseId?: string | null
  /** The database a note is the page of. Absent for any other item. Read an absent value as null. */
  pageDatabaseId?: string | null
}

export type LibraryFilter = "all" | LibraryKind | readonly LibraryKind[]

export function filterKinds(filter: LibraryFilter): readonly LibraryKind[] {
  if (filter === "all") return KIND_ORDER
  return typeof filter === "string" ? [filter] : filter
}

/** The kind each part of the sidebar holds. */
export const MODE_KIND = { notes: "note", decks: "deck", maps: "map" } as const

export const KIND_ORDER: readonly LibraryKind[] = ["note", "deck", "map"]

/** What the New menus make. A database is a page in the library and is listed right after it. */
export type NewKind = LibraryKind | "database"

export function newKinds(kinds: readonly LibraryKind[]): NewKind[] {
  return kinds.flatMap((kind): NewKind[] => (kind === "note" ? ["note", "database"] : [kind]))
}

export const KIND_ICON: Record<LibraryKind, string> = { note: "notes/page", deck: "square-stack", map: "network" }

export const KIND_KEY: Record<LibraryKind, string> = { note: "KindPages", deck: "KindDecks", map: "KindMaps" }
export const CREATE_KEY: Record<NewKind, string> = { note: "NewPage", database: "NewDatabase", deck: "NewDeck", map: "NewMap" }
export const CREATE_ICON: Record<NewKind, string> = { ...KIND_ICON, database: "notes/database" }

export function primaryFirst(kinds: readonly LibraryKind[], primary: LibraryKind | null): LibraryKind[] {
  if (!primary || !kinds.includes(primary)) return [...kinds]
  return [primary, ...kinds.filter((kind) => kind !== primary)]
}
