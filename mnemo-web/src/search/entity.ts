import type { Hit, HitKind } from "./types"

export type EntityKind = Exclude<HitKind, "route">

export const ITEM_ICON: Record<EntityKind, string> = {
  note: "notes/page",
  card: "rectangle-horizontal",
  deck: "square-stack",
  map: "network",
  database: "table-2",
}

// A card opens inside its deck and a database inside its host note, so neither has a page of its own.
const PAGE_OF: Partial<Record<EntityKind, string>> = { note: "notes", deck: "flashcard-deck", map: "mindmap" }

export function entityHit(kind: EntityKind, id: string, title: string): Hit {
  const page = PAGE_OF[kind]
  return { id: `${kind}:${id}`, kind, entityId: id, title, icon: ITEM_ICON[kind], href: page ? `#/${page}/${id}` : undefined }
}

export function stamp(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined
  const value = Date.parse(iso)
  return Number.isNaN(value) ? undefined : value
}
