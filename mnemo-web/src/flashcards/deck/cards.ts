import type { CardType, CardViewDto } from "@/api/types"

import { plainCardText } from "../card-format"
import { CLOZE_MASK } from "../study"

/** Cards per page. Offset paging, matching the desktop's fixed page size. */
export const PAGE_SIZE = 50

export const SEARCH_DEBOUNCE_MS = 250

// The deck table hides the answer behind a marker rather than showing it, so a
// cloze card's front reads the way it will during review. Note this is NOT the
// same pattern the desktop uses to gate saving a cloze card - that one matches a
// bare "{{c1::" prefix with no closing braces, so a half-typed marker saves fine
// and then renders here unreplaced.
const CLOZE_MARKER = /\{\{c\d+::(.*?)\}\}/g

const DAY_MS = 86_400_000

/** One line of whatever a card side holds, with every whitespace run closed up. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/**
 * Collapses a card's front into a single line for the table: cloze answers become
 * an ellipsis marker, the format bar's markers are dropped, maths reads out flat
 * rather than rendering a fraction into a 13px row, and all whitespace runs become
 * single spaces. Visual truncation is left to CSS so it follows the column's real
 * width.
 */
export function frontPreview(front: string): string {
  return oneLine(plainCardText(front.replace(CLOZE_MARKER, CLOZE_MASK)))
}

/** The back of a card as one line, the same way `frontPreview` flattens the front. */
export function backPreview(back: string): string {
  return oneLine(plainCardText(back))
}

/**
 * The back cell of a row. An occlusion card's back is the label of the mask it asks, so a mask
 * without one reads as such rather than leaving the cell blank.
 */
export function backCell(type: CardType, back: string, noLabel: string): string {
  const line = backPreview(back)
  return type === "occlusion" && !line ? noLabel : line
}

export interface TypeMarker {
  icon: string
  /** Translation key naming the type for assistive tech, or null where the glyph is decoration. */
  labelKey: string | null
}

/** The glyph a row carries where its type is not the plain kind, or null for a plain card. */
export function typeMarker(type: CardType): TypeMarker | null {
  if (type === "cloze") return { icon: "braces", labelKey: null }
  if (type === "occlusion") return { icon: "image", labelKey: "CardTypeOcclusion" }
  return null
}

export interface DueLabel {
  text: string
  /** Drives the accent colouring; false for suspended cards even if the date has passed. */
  isDue: boolean
}

/** The study day a new card is introduced, 0 being today. Null when the deck introduces no new cards. */
export function introductionDay(rank: number, todayRemaining: number, perDay: number): number | null {
  if (rank < todayRemaining) return 0
  if (perDay <= 0) return null
  return 1 + Math.floor((rank - todayRemaining) / perDay)
}

/** Days from which an introduction reads in months. */
const MONTH_FROM_DAYS = 60

/** "Today", "Tomorrow", "In 5d" or "In 3 months", or "New" when the deck never introduces it. */
export function introductionText(day: number | null, t: DueTranslate): string {
  if (day === null) return t("CardStateNew")
  if (day === 0) return t("DueToday")
  if (day === 1) return t("DueTomorrow")
  if (day < MONTH_FROM_DAYS) return t("DueInDaysLongFormat", { 0: day })
  return t("DueInMonthsFormat", { 0: Math.round(day / 30) })
}

type DueTranslate = (key: string, params?: Record<string, string | number>) => string

/** The DUE cell. A new card is never late: it says when it will be introduced, or "New" when that is unknown. */
export function dueLabel(view: CardViewDto, now: number, t: DueTranslate, introDay?: number | null): DueLabel {
  if (view.card.state === "suspended") return { text: "-", isDue: false }

  if (view.schedule.fsrsState === "new") {
    return { text: introDay === undefined ? t("CardStateNew") : introductionText(introDay, t), isDue: false }
  }

  const diff = new Date(view.schedule.dueDate).getTime() - now
  if (diff <= 0) {
    const overdue = Math.floor(-diff / DAY_MS)
    return overdue >= 1
      ? { text: t("DueOverdueFormat", { 0: overdue }), isDue: true }
      : { text: t("DueToday"), isDue: true }
  }

  const days = Math.ceil(diff / DAY_MS)
  return days === 1 ? { text: t("DueTomorrow"), isDue: false } : { text: t("DueInDaysLongFormat", { 0: days }), isDue: false }
}

/**
 * Tri-state for the select-all box. Indeterminate whenever the page is partly
 * selected; the desktop resolves that to "select all" on click rather than
 * clearing, so callers should act on the current state, not the box's next value.
 */
export function selectAllState(pageIds: string[], selected: ReadonlySet<string>): boolean | "indeterminate" {
  if (pageIds.length === 0) return false
  const count = pageIds.filter((id) => selected.has(id)).length
  if (count === 0) return false
  return count === pageIds.length ? true : "indeterminate"
}

/** Inclusive 1-based range of the current page, for the "{0}-{1} of {2}" footer. */
export function pageRange(offset: number, totalCount: number): { first: number; last: number } {
  return {
    first: totalCount === 0 ? 0 : offset + 1,
    last: Math.min(offset + PAGE_SIZE, totalCount),
  }
}
