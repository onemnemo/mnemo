import type { CardViewDto, DeckSummaryDto, PresetDto, QueuePlace } from "@/api/types"
import { pluralKey } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import { cardStateKind } from "../bits"

export type RescheduleMode = "due" | "reset" | "position"

export const MODES: readonly RescheduleMode[] = ["due", "reset", "position"]

/** The scheduler reaches no further than a hundred years. */
export const MAX_DAYS = 36500

export interface RescheduleSplit {
  fresh: CardViewDto[]
  scheduled: CardViewDto[]
  suspended: CardViewDto[]
  lapses: number
  freshDeckId: string | null
  total: number
}

export function splitSelection(views: CardViewDto[]): RescheduleSplit {
  const fresh: CardViewDto[] = []
  const scheduled: CardViewDto[] = []
  const suspended: CardViewDto[] = []
  for (const view of views) {
    const kind = cardStateKind(view.card, view.schedule)
    if (kind === "suspended") suspended.push(view)
    else if (kind === "new") fresh.push(view)
    else scheduled.push(view)
  }
  const deckIds = new Set(fresh.map((view) => view.card.deckId))
  return {
    fresh,
    scheduled,
    suspended,
    lapses: scheduled.reduce((sum, view) => sum + view.schedule.lapses, 0),
    freshDeckId: deckIds.size === 1 ? fresh[0].card.deckId : null,
    total: views.length,
  }
}

/** Position works on one deck's new queue. All new cards must share a single deck. */
export function availableModes(split: RescheduleSplit): RescheduleMode[] {
  return MODES.filter((mode) => mode !== "position" || split.freshDeckId !== null)
}

export function touchesNothing(split: RescheduleSplit, mode: RescheduleMode): boolean {
  if (mode === "due") return split.scheduled.length + split.fresh.length === 0
  if (mode === "reset") return split.scheduled.length === 0
  return split.fresh.length === 0
}

export function dayStartHourOf(
  views: CardViewDto[],
  decks: readonly Pick<DeckSummaryDto, "id" | "presetId">[] | undefined,
  presets: readonly Pick<PresetDto, "id" | "nextDayStartsAtHour">[] | undefined,
): number | null {
  if (!decks || !presets || views.length === 0) return null
  const hours = new Set<number>()
  for (const deckId of new Set(views.map((view) => view.card.deckId))) {
    const deck = decks.find((candidate) => candidate.id === deckId)
    const preset = deck ? presets.find((candidate) => candidate.id === deck.presetId) : undefined
    if (!preset) return null
    hours.add(preset.nextDayStartsAtHour)
  }
  return hours.size === 1 ? [...hours][0] : null
}

export function initialMode(split: RescheduleSplit): RescheduleMode {
  return split.total > 0 && split.fresh.length === split.total && split.freshDeckId !== null ? "position" : "due"
}

export interface RescheduleOptions {
  mode: RescheduleMode
  days: number
  matchInterval: boolean
  keepCounts: boolean
  place: QueuePlace
  /** One-based and read only when `place` is "at". */
  at: number
}

export const DEFAULT_OPTIONS: Omit<RescheduleOptions, "mode"> = {
  days: 1,
  matchInterval: false,
  keepCounts: true,
  place: "start",
  at: 1,
}

/** The server counts study days from the day start hour. The date must use it too. */
export function whenPhrase(days: number, fc: Fc, locale: string, now: Date, dayStartHour: number | null): string {
  if (days === 0) return fc("RescheduleWhenToday")
  if (dayStartHour === null) return counted(fc, locale, days, "RescheduleWhenInOneDay", "RescheduleWhenInDaysFormat")

  const date = new Date(now)
  date.setHours(date.getHours() - dayStartHour)
  // Before the day starts the study day is still yesterday. One day then reads as today.
  const skewed = date.getDate() !== now.getDate()
  date.setDate(date.getDate() + days)
  if (days === 1) return fc(skewed ? "RescheduleWhenToday" : "RescheduleWhenTomorrow")
  const withYear = date.getFullYear() !== now.getFullYear()
  return fc("RescheduleWhenOnFormat", {
    0: date.toLocaleDateString(locale, { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}) }),
  })
}

type Fc = (key: string, params?: Record<string, string | number>) => string

export function flashcardsT(t: TranslateFn): Fc {
  return (key, params) => t("Flashcards", key, params)
}

export function consequence(
  t: TranslateFn,
  split: RescheduleSplit,
  options: RescheduleOptions,
  queueAhead: number | null,
  locale: string,
  now: Date,
  dayStartHour: number | null,
): string {
  const fc = flashcardsT(t)
  const { fresh, scheduled, suspended, lapses } = split
  const suspendedClause = plural(fc, locale, suspended.length, "RescheduleSuspendedOne", "RescheduleSuspendedManyFormat")

  if (options.mode === "due") {
    const when = whenPhrase(options.days, fc, locale, now, dayStartHour)
    const parts = [
      plural(fc, locale, scheduled.length, "RescheduleDueScheduledOneFormat", "RescheduleDueScheduledManyFormat", when),
      // A due date graduates a new card. People do not expect that.
      plural(fc, locale, fresh.length, "RescheduleDueFreshOne", "RescheduleDueFreshManyFormat"),
      suspendedClause,
      options.matchInterval
        ? fc("RescheduleDueMatched")
        : scheduled.length > 0
          ? fc("RescheduleDueUnmatched")
          : null,
    ]
    return sentence(parts)
  }

  if (options.mode === "reset") {
    if (scheduled.length === 0) {
      return fc(suspended.length > 0 ? "RescheduleResetNothingSuspended" : "RescheduleResetNothing")
    }
    const counts = options.keepCounts
      ? lapses > 0
        ? plural(fc, locale, lapses, "RescheduleResetLapsesOne", "RescheduleResetLapsesManyFormat")
        : fc("RescheduleResetCountsKept")
      : fc("RescheduleResetCountsCleared")
    return sentence([
      plural(fc, locale, scheduled.length, "RescheduleResetOne", "RescheduleResetManyFormat"),
      counts,
      plural(fc, locale, fresh.length, "RescheduleResetIgnoredOne", "RescheduleResetIgnoredManyFormat"),
      suspendedClause,
    ])
  }

  const others = queueAhead === null || queueAhead <= 0 ? null : plural(fc, locale, queueAhead, "RescheduleOthersOne", "RescheduleOthersManyFormat")
  const moved =
    options.place === "at"
      ? counted(fc, locale, fresh.length, "ReschedulePositionAtOneFormat", "ReschedulePositionAtManyFormat", options.at)
      : placement(fc, locale, fresh.length, options.place, others)
  return sentence([
    moved,
    plural(fc, locale, scheduled.length, "ReschedulePositionIgnoredOne", "ReschedulePositionIgnoredManyFormat"),
    suspendedClause,
  ])
}

/** Keys are written out literally. A search finds each use. */
const PLACEMENT_KEYS = {
  start: {
    one: "ReschedulePositionFrontOne",
    many: "ReschedulePositionFrontManyFormat",
    othersOne: "ReschedulePositionFrontAheadOneFormat",
    othersMany: "ReschedulePositionFrontAheadManyFormat",
  },
  end: {
    one: "ReschedulePositionBackOne",
    many: "ReschedulePositionBackManyFormat",
    othersOne: "ReschedulePositionBackBehindOneFormat",
    othersMany: "ReschedulePositionBackBehindManyFormat",
  },
} as const

function placement(fc: Fc, locale: string, count: number, place: "start" | "end", others: string | null): string | null {
  const keys = PLACEMENT_KEYS[place]
  if (others === null) return plural(fc, locale, count, keys.one, keys.many)
  return counted(fc, locale, count, keys.othersOne, keys.othersMany, others)
}

/** Both forms of a pair read the count as `{0}` and any detail as `{1}`. */
function counted(fc: Fc, locale: string, count: number, one: string, many: string, detail?: string | number): string {
  return fc(pluralKey({ one, many }, count, locale), detail === undefined ? { 0: count } : { 0: count, 1: detail })
}

function plural(fc: Fc, locale: string, count: number, one: string, many: string, detail?: string | number): string | null {
  return count === 0 ? null : counted(fc, locale, count, one, many, detail)
}

function sentence(parts: (string | null)[]): string {
  return parts.filter((part): part is string => part !== null).join(" ")
}

export function applyLabelKey(mode: RescheduleMode): string {
  return mode === "due" ? "RescheduleApplyDue" : mode === "reset" ? "RescheduleApplyReset" : "RescheduleApplyPosition"
}

export type RescheduleRequest =
  | { mode: "due"; cardIds: string[]; days: number; matchInterval: boolean }
  | { mode: "reset"; cardIds: string[]; keepCounts: boolean }
  | { mode: "position"; cardIds: string[]; place: QueuePlace; position: number | null }

/** Every id is sent because the server applies the same skip rules the sentence describes. */
export function rescheduleRequest(cardIds: string[], options: RescheduleOptions): RescheduleRequest {
  switch (options.mode) {
    case "due":
      return { mode: "due", cardIds, days: clampDays(options.days), matchInterval: options.matchInterval }
    case "reset":
      return { mode: "reset", cardIds, keepCounts: options.keepCounts }
    case "position":
      return {
        mode: "position",
        cardIds,
        place: options.place,
        position: options.place === "at" ? Math.max(1, Math.round(options.at)) : null,
      }
  }
}

export function clampDays(days: number): number {
  if (!Number.isFinite(days)) return 0
  return Math.min(MAX_DAYS, Math.max(0, Math.round(days)))
}
