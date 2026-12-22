import type { GlobalSearchResponseDto, SearchResultItemDto } from "@/api/types"
import { tagCounts, type TagCount } from "@/notes/tags/tag-model"

import { entityHit, stamp, type EntityKind } from "./entity"
import { score } from "./score"
import type { Group, Hit, HitKind } from "./types"

export type ChipKind = EntityKind
export const CHIPS: readonly ChipKind[] = ["note", "database", "card", "deck", "map"]

export type EditedRange = "today" | "week" | "month"
export const EDITED_RANGES: readonly EditedRange[] = ["today", "week", "month"]

export interface Filters {
  chip: ChipKind | null
  titleOnly: boolean
  edited: EditedRange | null
}

export const NO_FILTERS: Filters = { chip: null, titleOnly: false, edited: null }

export function hasFilters(filters: Filters): boolean {
  return filters.titleOnly || filters.edited !== null
}

export const HOST_LIMIT = 50
export const GROUP_CAP = 5
const ROUTE_CAP = 4
const TAG_CAP = 20

export const MIN_HOST_QUERY = 2

const DAY = 86_400_000

export function tokensOf(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
}

export function editedCutoff(range: EditedRange, now: number): number {
  if (range === "week") return now - 7 * DAY
  if (range === "month") return now - 30 * DAY
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  return start.getTime()
}

export function titleHas(hit: Hit, tokens: readonly string[]): boolean {
  const title = hit.title.toLowerCase()
  return tokens.every((token) => title.includes(token))
}

// Shorter titles break ties because the more specific one is usually shorter.
function poolMatches(pool: readonly Hit[], query: string): Hit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return pool
    .map((hit) => ({ hit, value: score(hit, needle) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.hit.title.length - b.hit.title.length)
    .map((entry) => entry.hit)
}

function hostItemToHit(item: SearchResultItemDto): Hit | null {
  if (item.type === "note" || item.type === "mindmap") {
    return {
      ...entityHit(item.type === "note" ? "note" : "map", item.id, item.title),
      touchedAt: stamp(item.modifiedAt),
      snippet: item.preview ?? undefined,
    }
  }
  if (item.type === "flashcard") {
    const deckId = item.deckId ?? item.flashcard?.deckId ?? undefined
    const front = item.flashcard?.frontText || item.title
    return {
      ...entityHit("card", item.id, front),
      context: item.flashcard?.deckTitle ?? undefined,
      href: deckId ? `#/flashcard-deck/${deckId}` : undefined,
      deckId,
      front,
      back: item.flashcard?.backText ?? item.preview ?? undefined,
    }
  }
  return null
}

export interface HostAnswer {
  query: string
  hits: Hit[]
  totals: Partial<Record<ChipKind, number>>
  capped: Partial<Record<ChipKind, boolean>>
}

const GROUP_OF: Record<string, ChipKind> = { notes: "note", flashcards: "card", mindmaps: "map" }

export function hostAnswerOf(query: string, response: GlobalSearchResponseDto): HostAnswer {
  const answer: HostAnswer = { query, hits: [], totals: {}, capped: {} }
  for (const group of response.groups) {
    const kind = GROUP_OF[group.groupKey]
    if (!kind) continue
    answer.totals[kind] = group.totalMatched
    answer.capped[kind] = group.hasMore
    const seen = new Set<string>()
    for (const item of group.items) {
      const hit = hostItemToHit(item)
      if (!hit) continue
      // Cloze siblings read the same and the card view has no number to tell them apart.
      const same = hit.kind === "card" ? `${hit.deckId}|${hit.front}|${hit.back}` : hit.id
      if (seen.has(same)) continue
      seen.add(same)
      answer.hits.push(hit)
    }
  }
  return answer
}

// A hit in both keeps its pool place and takes the Host snippet.
export function mergeKind(pool: readonly Hit[], host: readonly Hit[]): Hit[] {
  const hostById = new Map(host.map((hit) => [hit.id, hit]))
  const known = new Set(pool.map((hit) => hit.id))
  const merged = pool.map((hit) => {
    const other = hostById.get(hit.id)
    if (!other) return hit
    return {
      ...hit,
      snippet: hit.snippet ?? other.snippet,
      touchedAt: hit.touchedAt ?? other.touchedAt,
    }
  })
  return [...merged, ...host.filter((hit) => !known.has(hit.id))]
}

// The Host sends no folder, icon or database, so a page it finds by its text takes them from the pool.
function withOwn(note: Hit, own: Hit | undefined): Hit {
  return own ? { ...own, snippet: note.snippet, touchedAt: own.touchedAt ?? note.touchedAt } : note
}

// A card takes its deck's last studied time because Edited reads that.
function withDeck(card: Hit, decks: ReadonlyMap<string, Hit>): Hit {
  const deck = card.deckId ? decks.get(card.deckId) : undefined
  if (!deck) return card
  return { ...card, touchedAt: deck.touchedAt, context: card.context ?? deck.title }
}

export interface SearchInput {
  pool: readonly Hit[]
  host: HostAnswer | null
  query: string
  filters: Filters
  now: number
  hidden?: ReadonlySet<string>
}

export interface ChipCount {
  n: number | null
  capped: boolean
}

export const NO_COUNTS: Record<ChipKind, ChipCount> = {
  note: { n: null, capped: false },
  database: { n: null, capped: false },
  card: { n: null, capped: false },
  deck: { n: null, capped: false },
  map: { n: null, capped: false },
}

export interface SearchView {
  groups: Group[]
  flat: Hit[]
  counts: Record<ChipKind, ChipCount>
}

// Return opens the first hit, so databases go first when one fits the query as well as the best page.
function groupOrder(rows: Record<ChipKind, Hit[]>, query: string): readonly ChipKind[] {
  const needle = query.trim().toLowerCase()
  const [database, note] = [rows.database[0], rows.note[0]]
  const first = database && (!note || score(database, needle) >= score(note, needle))
  return first ? ["database", ...CHIPS.filter((kind) => kind !== "database")] : CHIPS
}

export function searchView(input: SearchInput): SearchView {
  const { pool, host, query, filters, now, hidden } = input
  const tokens = tokensOf(query)
  const matched = poolMatches(pool, query)
  const of = (kind: HitKind) => matched.filter((hit) => hit.kind === kind)

  const found = new Set(host?.hits.filter((hit) => hit.kind === "note").map((hit) => hit.entityId))
  const notes = new Map(pool.filter((hit) => hit.kind === "note" && found.has(hit.entityId)).map((hit) => [hit.entityId, hit]))
  const hiddenHits = host?.hits.filter((hit) => hit.kind === "note" && hidden?.has(hit.entityId)).length ?? 0
  const decks = new Map(pool.filter((hit) => hit.kind === "deck").map((hit) => [hit.entityId, hit]))
  const hostOf = (kind: HitKind) => (host?.hits ?? []).filter((hit) => hit.kind === kind)

  const cutoff = filters.edited ? editedCutoff(filters.edited, now) : null
  const passes = (hit: Hit): boolean => {
    if (filters.titleOnly && !titleHas(hit, tokens)) return false
    if (cutoff !== null && !(hit.touchedAt !== undefined && hit.touchedAt >= cutoff)) return false
    return true
  }

  const rows: Record<ChipKind, Hit[]> = {
    note: mergeKind(
      of("note"),
      hostOf("note").filter((hit) => !hidden?.has(hit.entityId)).map((hit) => withOwn(hit, notes.get(hit.entityId))),
    ).filter(passes),
    database: of("database").filter(passes),
    card: hostOf("card").map((hit) => withDeck(hit, decks)).filter(passes),
    deck: of("deck").filter(passes),
    map: mergeKind(of("map"), hostOf("map")).filter(passes),
  }

  const filtered = hasFilters(filters)
  const counts = {} as Record<ChipKind, ChipCount>
  for (const kind of CHIPS) {
    const onHand = rows[kind].length
    const total = (host?.totals[kind] ?? 0) - (kind === "note" ? hiddenHits : 0)
    const unknown = kind === "card" && !host
    counts[kind] = {
      n: unknown ? null : filtered || kind === "deck" || kind === "database" ? onHand : Math.max(onHand, total),
      capped: kind === "card" && !filtered && Boolean(host && (host.capped.card || total >= HOST_LIMIT)),
    }
  }

  const cap = filters.chip ? HOST_LIMIT : GROUP_CAP
  const groups: Group[] = []
  for (const kind of groupOrder(rows, query)) {
    if (filters.chip && filters.chip !== kind) continue
    let hits = rows[kind]
    if (kind === "note" && !filters.chip) {
      // A database and the page it fills are one thing to the reader, so only the database is listed.
      const pages = new Set(rows.database.slice(0, cap).map((hit) => hit.pageNoteId))
      hits = hits.filter((hit) => !pages.has(hit.entityId))
    }
    if (hits.length > 0) groups.push({ key: kind, hits: hits.slice(0, cap) })
  }
  const routes = filters.chip ? [] : of("route").filter(passes).slice(0, ROUTE_CAP)
  if (routes.length > 0) groups.push({ key: "route", hits: routes })

  return { groups, flat: groups.flatMap((group) => group.hits), counts }
}

export function tagView(pool: readonly Hit[], query: string): Group[] {
  const needle = query.trim().toLowerCase()
  const groups: Group[] = []
  for (const kind of ["note", "deck"] as const) {
    const hits = pool.filter((hit) => hit.kind === kind && hit.tags?.some((tag) => tag.toLowerCase().includes(needle))).slice(0, TAG_CAP)
    if (hits.length > 0) groups.push({ key: kind, hits })
  }
  return groups
}

/** The pages with this tag, most recently edited first, narrowed to titles that hold every typed word. */
export function taggedPages(pool: readonly Hit[], tag: string, query: string): Hit[] {
  const wanted = tag.toLowerCase()
  const words = tokensOf(query)
  return pool
    .filter((hit) => hit.kind === "note" && hit.tags?.some((each) => each.toLowerCase() === wanted))
    .filter((hit) => {
      const title = hit.title.toLowerCase()
      return words.every((word) => title.includes(word))
    })
    .sort((a, b) => (b.touchedAt ?? 0) - (a.touchedAt ?? 0))
}

export function tagList(pool: readonly Hit[]): TagCount[] {
  return tagCounts(pool.filter((hit) => hit.kind === "note" || hit.kind === "deck").map((hit) => ({ tags: hit.tags ?? [] })))
}

// Found by key so rows arriving above it do not move it.
export function activeIndex(keys: readonly string[], activeKey: string | null): number {
  return activeKey === null ? -1 : keys.indexOf(activeKey)
}

export function settledActive(keys: readonly string[], activeKey: string | null, auto: boolean): string | null {
  if (!auto || keys.length === 0 || activeIndex(keys, activeKey) !== -1) return activeKey
  return keys[0]
}
