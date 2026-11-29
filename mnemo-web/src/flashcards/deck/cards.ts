import type { CardType, CardViewDto } from "@/api/types"

import { plainCardText } from "../card-format"
import { CLOZE_MASK } from "../study"

// Matches the desktop page size.
export const PAGE_SIZE = 50

export const SEARCH_DEBOUNCE_MS = 250

// The desktop save check matches a bare prefix. A half-typed marker can show here unreplaced.
const CLOZE_MARKER = /\{\{c\d+::(.*?)\}\}/g

const DAY_MS = 86_400_000

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function frontPreview(front: string): string {
  return oneLine(plainCardText(front.replace(CLOZE_MARKER, CLOZE_MASK)))
}

export function backPreview(back: string): string {
  return oneLine(plainCardText(back))
}

export function backCell(type: CardType, back: string, noLabel: string): string {
  const line = backPreview(back)
  return type === "occlusion" && !line ? noLabel : line
}

export interface TypeMarker {
  icon: string
  labelKey: string | null
}

export function typeMarker(type: CardType): TypeMarker | null {
  if (type === "cloze") return { icon: "braces", labelKey: null }
  if (type === "occlusion") return { icon: "image", labelKey: "CardTypeOcclusion" }
  return null
}

export interface DueLabel {
  text: string
  isDue: boolean
}

export function introductionDay(rank: number, todayRemaining: number, perDay: number): number | null {
  if (rank < todayRemaining) return 0
  if (perDay <= 0) return null
  return 1 + Math.floor((rank - todayRemaining) / perDay)
}

const MONTH_FROM_DAYS = 60

export function introductionText(day: number | null, t: DueTranslate): string {
  if (day === null) return t("CardStateNew")
  if (day === 0) return t("DueToday")
  if (day === 1) return t("DueTomorrow")
  if (day < MONTH_FROM_DAYS) return t("DueInDaysLongFormat", { 0: day })
  return t("DueInMonthsFormat", { 0: Math.round(day / 30) })
}

type DueTranslate = (key: string, params?: Record<string, string | number>) => string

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

// Callers act on the current state rather than the next value.
export function selectAllState(pageIds: string[], selected: ReadonlySet<string>): boolean | "indeterminate" {
  if (pageIds.length === 0) return false
  const count = pageIds.filter((id) => selected.has(id)).length
  if (count === 0) return false
  return count === pageIds.length ? true : "indeterminate"
}

export function pageRange(offset: number, totalCount: number): { first: number; last: number } {
  return {
    first: totalCount === 0 ? 0 : offset + 1,
    last: Math.min(offset + PAGE_SIZE, totalCount),
  }
}
