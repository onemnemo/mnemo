import type { GlobalSearchResponseDto, SearchResultItemDto } from "@/api/types"
import { tagCounts, type TagCount } from "@/notes/tags/tag-model"

import { score } from "./score"
import type { Group, Hit, HitKind } from "./types"

export type ChipKind = "note" | "card" | "deck" | "map"
export const CHIPS: readonly ChipKind[] = ["note", "card", "deck", "map"]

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

/** Pool hits that answer the query, best first. Shorter titles break ties because the more specific one is usually shorter. */
export function poolMatches(pool: readonly Hit[], query: string): Hit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return pool
    .map((hit) => ({ hit, value: score(hit, needle) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.hit.title.length - b.hit.title.length)
    .map((entry) => entry.hit)
}

function stamp(iso: string | null): number | undefined {
  if (!iso) return undefined
  const value = Date.parse(iso)
  return Number.isNaN(value) ? undefined : value
}

export function hostItemToHit(item: SearchResultItemDto): Hit | null {
  if (item.type === "note") {
    return {
      id: `note:${item.id}`,
      kind: "note",
      entityId: item.id,
      title: item.title,
      href: `#/notes/${item.id}`,
      icon: "common/file-text",
      touchedAt: stamp(item.modifiedAt),
      snippet: item.preview ?? undefined,
    }
  }
  if (item.type === "mindmap") {
    return {
      id: `map:${item.id}`,
      kind: "map",
      entityId: item.id,
      title: item.title,
      href: `#/mindmap/${item.id}`,
      icon: "network",
      touchedAt: stamp(item.modifiedAt),
      snippet: item.preview ?? undefined,
    }
  }
  if (item.type === "flashcard") {
    const deckId = item.deckId ?? item.flashcard?.deckId ?? undefined
    const front = item.flashcard?.frontText || item.title
    return {
      id: `card:${item.id}`,
      kind: "card",
      entityId: item.id,
      title: front,
      context: item.flashcard?.deckTitle ?? undefined,
      href: deckId ? `#/flashcard-deck/${deckId}` : undefined,
      icon: "rectangle-horizontal",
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
      // Cloze siblings read the same, and the card view carries no number to tell them apart.
      const same = hit.kind === "card" ? `${hit.deckId}|${hit.front}|${hit.back}` : hit.id
      if (seen.has(same)) continue
      seen.add(same)
      answer.hits.push(hit)
    }
  }
  return answer
}

/** Pool hits in pool order, then the Host's own hits in Host order. A hit in both keeps its pool place and takes the Host's snippet. */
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

/** A card takes its deck's last studied time, which is what Edited reads. */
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
}

export interface ChipCount {
  n: number | null
  capped: boolean
}

export interface SearchView {
  groups: Group[]
  flat: Hit[]
  counts: Record<ChipKind, ChipCount>
}

const KIND_ORDER: readonly ChipKind[] = ["note", "card", "deck", "map"]

export function searchView(input: SearchInput): SearchView {
  const { pool, host, query, filters, now } = input
  const tokens = tokensOf(query)
  const matched = poolMatches(pool, query)
  const of = (kind: HitKind) => matched.filter((hit) => hit.kind === kind)

  const decks = new Map(pool.filter((hit) => hit.kind === "deck").map((hit) => [hit.entityId, hit]))
  const hostOf = (kind: HitKind) =>
    (host?.hits ?? []).filter((hit) => hit.kind === kind).map((hit) => (kind === "card" ? withDeck(hit, decks) : hit))

  const cutoff = filters.edited ? editedCutoff(filters.edited, now) : null
  const passes = (hit: Hit): boolean => {
    if (filters.titleOnly && !titleHas(hit, tokens)) return false
    if (cutoff !== null && !(hit.touchedAt !== undefined && hit.touchedAt >= cutoff)) return false
    return true
  }

  const rows: Record<ChipKind, Hit[]> = {
    note: mergeKind(of("note"), hostOf("note")).filter(passes),
    card: mergeKind([], hostOf("card")).filter(passes),
    deck: of("deck").filter(passes),
    map: mergeKind(of("map"), hostOf("map")).filter(passes),
  }

  const filtered = hasFilters(filters)
  const counts = {} as Record<ChipKind, ChipCount>
  for (const kind of CHIPS) {
    const onHand = rows[kind].length
    const total = host?.totals[kind] ?? 0
    const unknown = kind === "card" && !host
    counts[kind] = {
      n: unknown ? null : filtered || kind === "deck" ? onHand : Math.max(onHand, total),
      capped: kind === "card" && !filtered && Boolean(host && (host.capped.card || total >= HOST_LIMIT)),
    }
  }

  const cap = filters.chip ? HOST_LIMIT : GROUP_CAP
  const groups: Group[] = []
  for (const kind of KIND_ORDER) {
    if (filters.chip && filters.chip !== kind) continue
    if (rows[kind].length > 0) groups.push({ key: kind, hits: rows[kind].slice(0, cap) })
  }
  const routes = filters.chip ? [] : of("route").filter(passes).slice(0, ROUTE_CAP)
  if (routes.length > 0) groups.push({ key: "route", hits: routes })

  return { groups, flat: groups.flatMap((group) => group.hits), counts }
}

/** Pages and decks with a tag that contains the query, pages first. */
export function tagView(pool: readonly Hit[], query: string): Group[] {
  const needle = query.trim().toLowerCase()
  const groups: Group[] = []
  for (const kind of ["note", "deck"] as const) {
    const hits = pool.filter((hit) => hit.kind === kind && hit.tags?.some((tag) => tag.toLowerCase().includes(needle))).slice(0, TAG_CAP)
    if (hits.length > 0) groups.push({ key: kind, hits })
  }
  return groups
}

/** Every tag in use across pages and decks with how many carry it, for a bare `#`. */
export function tagList(pool: readonly Hit[]): TagCount[] {
  return tagCounts(pool.filter((hit) => hit.kind === "note" || hit.kind === "deck").map((hit) => ({ tags: hit.tags ?? [] })))
}

/** Where the active row now is, by key, so rows arriving above it do not move it. -1 when none is active. */
export function activeIndex(keys: readonly string[], activeKey: string | null): number {
  return activeKey === null ? -1 : keys.indexOf(activeKey)
}

/** The first row becomes the active one once a query has results and nothing valid is active. */
export function settledActive(keys: readonly string[], activeKey: string | null, auto: boolean): string | null {
  if (!auto || keys.length === 0 || activeIndex(keys, activeKey) !== -1) return activeKey
  return keys[0]
}
