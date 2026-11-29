export type HitKind = "note" | "card" | "deck" | "map" | "route"

export interface Hit {
  id: string
  kind: HitKind
  entityId: string
  title: string
  context?: string
  icon?: string
  emoji?: string | null
  href?: string
  keywords?: string
  tags?: string[]
  deckId?: string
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

export type GroupKey = "note" | "card" | "deck" | "map" | "route" | "recent"

export interface Group {
  key: GroupKey
  hits: Hit[]
}

export const canPeek = (hit: Hit) => hit.kind !== "route"
export const canOpenInTab = (hit: Hit): hit is Hit & { href: string } => hit.kind !== "route" && Boolean(hit.href)
