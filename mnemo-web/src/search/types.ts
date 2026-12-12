export type HitKind = "note" | "card" | "deck" | "map" | "database" | "route"

export interface Hit {
  id: string
  kind: HitKind
  entityId: string
  title: string
  context?: string
  /** Where the item is, shown in place of the context and never searched. */
  place?: string
  icon?: string
  emoji?: string | null
  href?: string
  keywords?: string
  tags?: string[]
  deckId?: string
  /** The note that is this database's own page. */
  pageNoteId?: string
  // Epoch milliseconds.
  touchedAt?: number
  snippet?: string
  front?: string
  back?: string
  folded?: FoldedHit
}

export interface FoldedHit {
  title: string
  context: string
  keywords: string
}

export type Scope = null | "tags"

export type GroupKey = "note" | "card" | "deck" | "map" | "database" | "route" | "recent"

export interface Group {
  key: GroupKey
  hits: Hit[]
}

export const canPeek = (hit: Hit) => hit.kind !== "route" && hit.kind !== "database"
export const canOpenInTab = (hit: Hit): hit is Hit & { href: string } => hit.kind !== "route" && Boolean(hit.href)
