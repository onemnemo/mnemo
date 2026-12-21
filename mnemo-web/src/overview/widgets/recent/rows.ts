import type { DeckSummaryDto, NoteSummaryDto, StatRecordDto } from "@/api/types"

import type { DatabasePlaces } from "@/databases/places"

import { readDateTime } from "../../stats"

const DECK_KEY_PREFIX = "deck:"

export type RecentKind = "note" | "deck"

export interface RecentRow {
  kind: RecentKind
  id: string
  title: string
  /** The database a row is in. */
  context?: string
  icon: string | null
  isDatabase?: boolean
  touchedAt: number
  href: string
}

export interface RecentOptions {
  limit: number
  places: DatabasePlaces
  untitled: string
}

function parseDate(timestamp: string | null): number | undefined {
  if (timestamp === null) return undefined
  const parsed = Date.parse(timestamp)
  return Number.isNaN(parsed) ? undefined : parsed
}

// The statistics record gives a deck's time first and lastStudied second.
// A deck with neither has never been practised and is left out.
export function buildRecentRows(
  notes: readonly NoteSummaryDto[],
  deckRecords: readonly StatRecordDto[],
  decks: readonly DeckSummaryDto[],
  options: RecentOptions,
): RecentRow[] {
  const rows: RecentRow[] = []

  for (const note of notes) {
    const touchedAt = parseDate(note.modifiedAt)
    if (touchedAt === undefined) continue
    const title = note.title.trim()
    // A new row has no name yet, so a list of them would say nothing.
    if (note.databaseId && (title === "" || options.places.hides(note))) continue
    rows.push({
      kind: "note",
      id: note.id,
      title: title === "" ? options.untitled : title,
      context: options.places.nameFor(note),
      icon: note.emoji ?? null,
      isDatabase: Boolean(note.pageDatabaseId),
      touchedAt,
      href: `#/notes/${note.id}`,
    })
  }

  const stamps = new Map<string, number>()
  for (const record of deckRecords) {
    const deckId = record.key.startsWith(DECK_KEY_PREFIX) ? record.key.slice(DECK_KEY_PREFIX.length) : record.key
    const stamp = readDateTime(record.fields, "last_practiced")
    if (stamp !== undefined) stamps.set(deckId, stamp)
  }

  for (const deck of decks) {
    // The record can outlive its deck. The deck list decides whether a row exists.
    const touchedAt = stamps.get(deck.id) ?? parseDate(deck.lastStudied)
    if (touchedAt === undefined) continue
    rows.push({
      kind: "deck",
      id: deck.id,
      title: deck.name,
      icon: deck.icon,
      touchedAt,
      href: `#/flashcard-deck/${deck.id}`,
    })
  }

  return rows.sort((left, right) => right.touchedAt - left.touchedAt).slice(0, Math.max(0, options.limit))
}
