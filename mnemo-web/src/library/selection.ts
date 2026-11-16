import type { LibraryKind } from "./types"

const ROUTE_KINDS: Record<string, LibraryKind> = {
  notes: "note",
  "flashcard-deck": "deck",
  mindmap: "map",
}

export interface LibrarySelection {
  kind: LibraryKind
  id: string
}

/** The item a location hash has open, if any. */
export function selectionFromHash(hash: string): LibrarySelection | null {
  const [route, id] = hash.replace(/^#\/?/, "").split("/")
  const kind = ROUTE_KINDS[route ?? ""]
  return kind && id ? { kind, id } : null
}

/** The route key and parameter that open an item. */
export function routeOfItem(kind: LibraryKind, id: string): [string, string] {
  switch (kind) {
    case "note":
      return ["notes", id]
    case "deck":
      return ["flashcard-deck", id]
    case "map":
      return ["mindmap", id]
  }
}
