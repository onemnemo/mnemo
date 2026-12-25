/** What the date picker shows and writes. Pure: the locale and today are inputs. */

import type { DateValue } from "../model/date"
import { perLocale } from "./format"

/** The time Include time starts with. */
export const DEFAULT_TIME = "09:00"

const pad = (value: number, width = 2) => String(value).padStart(width, "0")

/** A local calendar day as stored: YYYY-MM-DD. */
export function isoDay(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

export function todayOf(now: Date): string {
  return isoDay(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export const dayOf = (wall: string) => wall.slice(0, 10)
export const timeOf = (wall: string): string | null => (wall.length > 10 ? wall.slice(11, 16) : null)

/** Regions whose weeks start on Sunday, for engines without `Intl.Locale` week info. */
const SUNDAY_REGIONS = new Set(["US", "CA", "JP", "BR", "MX", "IL", "KR", "TW", "HK", "PH", "IN", "ZA", "AU", "SA"])

/** The first day of the week, 0 for Sunday to 6 for Saturday. */
export function weekStartOf(locale: string): number {
  try {
    const info = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    const first = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay
    if (first !== undefined) return first % 7
    const region = info.maximize().region
    return region && SUNDAY_REGIONS.has(region) ? 0 : 1
  } catch {
    return 1
  }
}

function weekdayOf(year: number, month: number, day: number): number {
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCDay()
}

function daysIn(year: number, month: number): number {
  const date = new Date(0)
  date.setUTCFullYear(year, month, 0)
  return date.getUTCDate()
}

/** Moves a month by `delta`. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

/** Six weeks of days around a month, starting on the locale's first weekday. */
export function monthGrid(year: number, month: number, weekStart: number): { iso: string; day: number; inMonth: boolean }[] {
  const lead = (weekdayOf(year, month, 1) - weekStart + 7) % 7
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)
  const previousDays = daysIn(previous.year, previous.month)
  const days = daysIn(year, month)
  return Array.from({ length: 42 }, (_, index) => {
    const day = index - lead + 1
    if (day < 1) {
      const shown = previousDays + day
      return { iso: isoDay(previous.year, previous.month, shown), day: shown, inMonth: false }
    }
    if (day > days) return { iso: isoDay(next.year, next.month, day - days), day: day - days, inMonth: false }
    return { iso: isoDay(year, month, day), day, inMonth: true }
  })
}

/** Moves a stored day by whole months, keeping the day of the month where the month has it. */
export function addMonths(iso: string, delta: number): string {
  const moved = shiftMonth(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), delta)
  return isoDay(moved.year, moved.month, Math.min(Number(iso.slice(8, 10)), daysIn(moved.year, moved.month)))
}

/** Adds days to a stored day. */
export function addDays(iso: string, delta: number): string {
  const date = new Date(0)
  date.setUTCFullYear(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)) + delta)
  return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

function validDay(year: number, month: number, day: number): string | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null
  return isoDay(year, month, day)
}

/** The order the locale writes a numeric date in, such as ["day", "month", "year"]. */
const numericOrder = perLocale((locale): ("day" | "month" | "year")[] => {
  const parts = new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(2001, 10, 22))
  return parts.flatMap((part) => (part.type === "day" || part.type === "month" || part.type === "year" ? [part.type] : []))
})

const DOTTED_ORDER: ("day" | "month" | "year")[] = ["day", "month", "year"]

const TIME = /^(\d{1,2})(?::(\d{2}))?\s*([ap]\.?\s*m\.?)?$/i

const plain = (text: string) => text.toLowerCase().replace(/[\s.]/g, "")

/** The locale's mark for a time before noon and after it, as Intl writes them: "AM", "p. m.", "午後". */
const dayPeriods = perLocale((locale) => {
  const mark = (hour: number) => {
    try {
      const parts = new Intl.DateTimeFormat(locale, { hour: "numeric", hour12: true, timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2026, 0, 1, hour)))
      return plain(parts.find((part) => part.type === "dayPeriod")?.value ?? "")
    } catch {
      return ""
    }
  }
  return { am: mark(9), pm: mark(21) }
})

/** A typed time as HH:mm, or null. Takes 24 hour times and 12 hour times with am or pm or the locale's own marks. */
export function parseTypedTime(text: string, locale = "en"): string | null {
  let rest = plain(text)
  let period: "a" | "p" | undefined
  const { am, pm } = dayPeriods(locale)
  for (const [mark, which] of [[am, "a"], [pm, "p"]] as const) {
    if (mark === "" || period) continue
    if (rest.startsWith(mark)) rest = rest.slice(mark.length)
    else if (rest.endsWith(mark)) rest = rest.slice(0, -mark.length)
    else continue
    period = which
  }
  const match = TIME.exec(rest)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  const meridiem = period ?? match[3]?.toLowerCase()
  if (meridiem) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (meridiem.startsWith("p") ? 12 : 0)
  } else if (match[2] === undefined) return null
  if (hour > 23 || minute > 59) return null
  return `${pad(hour)}:${pad(minute)}`
}

/** The month names of the locale and of English, short and long, each to its number. */
const monthNames = perLocale((locale): ReadonlyMap<string, number> => {
  const found = new Map<string, number>()
  for (const each of ["en", locale]) {
    for (const month of ["short", "long"] as const) {
      // A month is written one way alone and another inside a date, as in "dic" and "diciembre".
      for (const options of [{ month }, { year: "numeric", month, day: "numeric" }] as const) {
        const format = new Intl.DateTimeFormat(each, { ...options, timeZone: "UTC" })
        for (let index = 0; index < 12; index++) {
          const name = format.formatToParts(new Date(Date.UTC(2026, index, 15))).find((part) => part.type === "month")?.value
          if (name && !/^\d/.test(name)) found.set(plain(name), index + 1)
        }
      }
    }
  }
  return found
})

const MONTH_FIRST = /^(\p{L}+)\.?\s+(\d{1,2}),?\s+(\d{4})(?:[\s,]+(.+))?$/u
const DAY_FIRST = /^(\d{1,2})\.?\s+(?:de\s+)?(\p{L}+)\.?,?\s+(?:de\s+)?(\d{4})(?:[\s,]+(.+))?$/u

/** A date that names its month, as a cell shows one: "Dec 24, 2026", "24. des. 2026". */
function namedMonthDate(text: string, locale: string): { day: string | null; rest: string | undefined } | null {
  const first = MONTH_FIRST.exec(text)
  const second = first ? null : DAY_FIRST.exec(text)
  const match = first ?? second
  if (!match) return null
  const month = monthNames(locale).get(plain(first ? match[1] : match[2]))
  if (month === undefined) return null
  return { day: validDay(Number(match[3]), month, Number(first ? match[2] : match[1])), rest: match[4]?.replace(/^at\s+/i, "") }
}

/** A Japanese date with its units, as in 2026年12月22日. */
function kanjiDate(text: string): { day: string | null; rest: string | undefined } | null {
  const match = /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s*(.+))?$/.exec(text)
  return match && { day: validDay(Number(match[1]), Number(match[2]), Number(match[3])), rest: match[4] }
}

/**
 * A typed date as a stored day, with its time when one follows: ISO (2026-12-05), the locale's numeric
 * short date (05.12.2026, 12/5/2026) or a date with the month's name. Null when the text is none of them.
 * Dates with dots are always day first.
 */
export function parseTypedDate(text: string, locale: string): { day: string; time: string | null } | null {
  const trimmed = text.trim()
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s,]+(.+))?$/.exec(trimmed)
  const numeric = /^(\d{1,4})[./\-\s]+(\d{1,2})[./\-\s]+(\d{1,4})\.?(?:[\s,]+(.+))?$/.exec(trimmed)
  const named = namedMonthDate(trimmed, locale) ?? kanjiDate(trimmed)
  let day: string | null = null
  let rest: string | undefined
  if (named) {
    day = named.day
    rest = named.rest
  } else if (iso) {
    day = validDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))
    rest = iso[4]
  } else if (numeric) {
    const dotted = /^\d{1,2}\.\s*\d{1,2}\./.test(trimmed)
    const order = dotted ? DOTTED_ORDER : numericOrder(locale)
    const value = (part: "day" | "month" | "year") => Number(numeric[order.indexOf(part) + 1])
    let year = value("year")
    if (numeric[order.indexOf("year") + 1].length <= 2) year += 2000
    day = validDay(year, value("month"), value("day"))
    rest = numeric[4]
  }
  if (day === null) return null
  if (rest === undefined) return { day, time: null }
  const time = parseTypedTime(rest, locale)
  return time === null ? null : { day, time }
}

/** A wall time: the day, with the time when there is one. */
export const wallOf = (day: string, time: string | null) => (time === null ? day : `${day}T${time}`)

/**
 * The value with one end set to a day (and the time it had, or the start's time), the ends swapped if the
 * end comes first. Unknown keys of the old value stay.
 */
export function withDay(value: DateValue | null, which: "start" | "end", day: string): DateValue {
  if (value === null) return { start: day }
  const time = timeOf(which === "end" && value.end !== undefined ? value.end : value.start)
  const next = { ...value, [which]: wallOf(day, time) }
  return ordered(next)
}

/** Swaps the ends when the end comes first. */
export function ordered(value: DateValue): DateValue {
  return value.end !== undefined && value.end < value.start ? { ...value, start: value.end, end: value.start } : value
}

/** Turns the range on (ending where it starts) or off. */
export function withEnd(value: DateValue, on: boolean): DateValue {
  if (on) return value.end !== undefined ? value : { ...value, end: value.start }
  const { end: _end, ...rest } = value
  return rest
}

/** Turns the time on (at 9:00) or off. Off drops the zone, which a whole day may not have. */
export function withTime(value: DateValue, on: boolean): DateValue {
  if (on) {
    if (timeOf(value.start) !== null) return value
    return { ...value, start: wallOf(value.start, DEFAULT_TIME), ...(value.end !== undefined ? { end: wallOf(value.end, DEFAULT_TIME) } : {}) }
  }
  const { tz: _tz, ...rest } = value
  return { ...rest, start: dayOf(value.start), ...(value.end !== undefined ? { end: dayOf(value.end) } : {}) }
}

/**
 * The value with one end set from typed text. The start decides whether the value has a time: a time
 * typed on the start turns it on for both ends, and a time typed on the end of a whole-day range is dropped.
 */
export function withTyped(value: DateValue | null, which: "start" | "end", day: string, time: string | null): DateValue {
  if (value === null) return { start: wallOf(day, time) }
  if (which === "end") {
    if (value.end === undefined) return value
    const startTime = timeOf(value.start)
    const end = wallOf(day, startTime === null ? null : (time ?? timeOf(value.end) ?? startTime))
    return ordered({ ...value, end })
  }
  const startTime = time ?? timeOf(value.start)
  const start = wallOf(day, startTime)
  if (value.end === undefined) return { ...value, start }
  const end = wallOf(dayOf(value.end), startTime === null ? null : (timeOf(value.end) ?? startTime))
  return ordered({ ...value, start, end })
}
