import { KIND_ORDER, type LibraryKind } from "./types"

const KIND_ROUTE: Record<LibraryKind, string> = {
  note: "notes",
  deck: "flashcard-deck",
  map: "mindmap",
}

export interface LibrarySelection {
  kind: LibraryKind
  id: string
}

/** The item a location hash has open, if any. */
export function selectionFromHash(hash: string): LibrarySelection | null {
  const [route, id] = hash.replace(/^#\/?/, "").split("/")
  const kind = KIND_ORDER.find((candidate) => KIND_ROUTE[candidate] === route)
  return kind && id ? { kind, id } : null
}

/** The route key and parameter that open an item. */
export function routeOfItem(kind: LibraryKind, id: string): [string, string] {
  return [KIND_ROUTE[kind], id]
}
