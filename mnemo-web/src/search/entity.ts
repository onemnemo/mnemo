import type { Hit, HitKind } from "./types"

export type EntityKind = Exclude<HitKind, "route">

/** The glyph each kind of item is drawn with, in the palette, its chips and the tab titles. */
export const ITEM_ICON: Record<EntityKind, string> = {
  note: "common/file-text",
  card: "rectangle-horizontal",
  deck: "square-stack",
  map: "network",
}

/** The page of each kind that has one. A card opens inside its deck, so its page comes from the deck id. */
const PAGE_OF: Partial<Record<EntityKind, string>> = { note: "notes", deck: "flashcard-deck", map: "mindmap" }

/** The fields every source gives a hit the same way: its id across kinds, its icon and its page. */
export function entityHit(kind: EntityKind, id: string, title: string): Hit {
  const page = PAGE_OF[kind]
  return { id: `${kind}:${id}`, kind, entityId: id, title, icon: ITEM_ICON[kind], href: page ? `#/${page}/${id}` : undefined }
}

/** An ISO date as epoch milliseconds, or undefined when there is none or it does not parse. */
export function stamp(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined
  const value = Date.parse(iso)
  return Number.isNaN(value) ? undefined : value
}
