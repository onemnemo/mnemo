/** How a stored value is written in a cell. Pure: the locale is an input. */

import { formatNumber } from "../model/cell"
import type { DateValue } from "../model/date"
import type { PropertyConfig } from "../model/schema"

const WALL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/

/** Stored by the host. Only add to the end. Unknown values read as plain. */
export const NUMBER_FORMATS = ["plain", "separators", "percent", "currency", "unit"] as const
export type NumberFormat = (typeof NUMBER_FORMATS)[number]
export const DATE_FORMATS = ["medium", "long", "short", "iso"] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

export function numberFormatOf(config: PropertyConfig | undefined): NumberFormat {
  const format = config?.format
  if (format === "currency") return currencyOf(config) === undefined ? "plain" : format
  if (format === "unit") return unitOf(config) === undefined ? "plain" : format
  return (NUMBER_FORMATS as readonly string[]).includes(format ?? "") ? (format as NumberFormat) : "plain"
}

/** The currency code if it has a form `Intl` accepts. */
export function currencyOf(config: PropertyConfig | undefined): string | undefined {
  return /^[A-Z]{3}$/.test(config?.currency ?? "") ? config?.currency : undefined
}

/** A unit cannot start with these. They would read as part of the number. */
export const NOT_A_UNIT_START = /^[\p{Nd}+\-\u2212.,\s]+/u

export function unitOf(config: PropertyConfig | undefined): string | undefined {
  const unit = config?.unit ?? ""
  return unit === "" || NOT_A_UNIT_START.test(unit) ? undefined : unit
}

export function dateFormatOf(config: PropertyConfig | undefined): DateFormat {
  const format = config?.format
  return (DATE_FORMATS as readonly string[]).includes(format ?? "") ? (format as DateFormat) : "medium"
}

/** Undefined unless the property sets 0 to 5 decimals. The number then shows as stored. */
export function decimalsOf(config: PropertyConfig | undefined): number | undefined {
  const decimals = config?.decimals
  return typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 5 ? decimals : undefined
}

/**
 * Removes float noise so 0.1 + 0.2 shows as 0.3. A double is accurate to 15 significant digits.
 * Integers keep all digits. For display only. Never store the result.
 */
export function tidyNumber(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toPrecision(15))
}

/** Caches `make` per locale. Building formatters is slow and a paste reads every value. */
export function perLocale<T>(make: (locale: string) => T): (locale: string) => T {
  const made = new Map<string, T>()
  return (locale) => {
    let found = made.get(locale)
    if (found === undefined) {
      found = make(locale)
      made.set(locale, found)
    }
    return found
  }
}

const numberFormatters = new Map<string, Intl.NumberFormat>()

/** Building a formatter costs far more than using one, and every number cell asks for one as it mounts. */
export function numberFormatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale} ${JSON.stringify(options)}`
  let made = numberFormatters.get(key)
  if (!made) {
    made = new Intl.NumberFormat(locale, options)
    numberFormatters.set(key, made)
  }
  return made
}

/** Percent does not multiply. 50 shows as 50%. A currency without set decimals uses its usual ones. */
export function formatNumberCell(value: number, config: PropertyConfig | undefined, locale: string): string {
  const decimals = decimalsOf(config)
  const format = numberFormatOf(config)
  const shown = tidyNumber(value)
  if (decimals === undefined && format === "plain") return formatNumber(shown)
  const places = decimals === undefined ? undefined : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  if (format === "currency") return numberFormatter(locale, { style: "currency", currency: currencyOf(config), ...places }).format(shown)
  const text = numberFormatter(locale, { ...(places ?? { maximumFractionDigits: 20 }), useGrouping: format === "separators" || format === "unit" }).format(shown)
  if (format === "percent") return `${text}%`
  return format === "unit" ? `${text}\u00a0${unitOf(config)}` : text
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>()

/** Building a formatter costs far more than using one, and every date cell asks for one as it mounts. */
function dateFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`
  let made = dateFormatters.get(key)
  if (!made) {
    made = new Intl.DateTimeFormat(locale, options)
    dateFormatters.set(key, made)
  }
  return made
}

function wallDate(text: string): { date: Date; hasTime: boolean } | null {
  const match = WALL.exec(text)
  if (!match) return null
  const date = new Date(0)
  date.setUTCFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  date.setUTCHours(Number(match[4] ?? 0), Number(match[5] ?? 0), 0, 0)
  return { date, hasTime: match[4] !== undefined }
}

/**
 * Day and short month, plus the year if it is not `thisYear`. The medium date style is all digits in some
 * languages and cannot leave out the year.
 */
function compactDate(date: Date, year: number, hasTime: boolean, locale: string, hour12: boolean | undefined, thisYear: number, timeZone?: string): string {
  // A 24 hour clock keeps its leading zero like the table does.
  const twelve = hasTime && dateFormatter(locale, { hour: "numeric", hour12 }).resolvedOptions().hour12
  return dateFormatter(locale, {
    month: "short",
    day: "numeric",
    ...(year === thisYear ? {} : { year: "numeric" }),
    ...(hasTime ? { hour: twelve ? "numeric" : "2-digit", minute: "2-digit", hour12 } : {}),
    timeZone,
  }).format(date)
}

function formatWall(text: string, locale: string, hour12: boolean | undefined, format: DateFormat, thisYear?: number): string {
  const wall = wallDate(text)
  if (!wall) return text
  if (format !== "medium") {
    const year = format === "long" && wall.date.getUTCFullYear() === thisYear ? undefined : "numeric"
    const day =
      format === "iso"
        ? text.slice(0, 10)
        : dateFormatter(locale, { year, month: format === "long" ? "long" : "numeric", day: "numeric", timeZone: "UTC" }).format(wall.date)
    if (!wall.hasTime) return day
    // Joined by hand. Intl puts a word between a long date and its time that paste would have to parse.
    return `${day} ${dateFormatter(locale, { timeStyle: "short", hour12, timeZone: "UTC" }).format(wall.date)}`
  }
  if (thisYear !== undefined) return compactDate(wall.date, wall.date.getUTCFullYear(), wall.hasTime, locale, hour12, thisYear, "UTC")
  return dateFormatter(locale, {
    dateStyle: "medium",
    ...(wall.hasTime ? { timeStyle: "short", hour12 } : {}),
    // The stored text is a wall time. Format it in UTC like it was read.
    timeZone: "UTC",
  }).format(wall.date)
}

/**
 * A date with its time and end date if it has them. With `thisYear` the medium format is short.
 * Medium and long also leave out that year.
 */
export function formatDateCell(value: DateValue, locale: string, hour12?: boolean, format: DateFormat = "medium", thisYear?: number): string {
  const start = formatWall(value.start, locale, hour12, format, thisYear)
  return value.end === undefined ? start : `${start} \u2192 ${formatWall(value.end, locale, hour12, format, thisYear)}`
}

/** Each date format with an example date in `year`. Formats that look the same as an earlier one are left out. */
export function dateFormatChoices(locale: string, year: number, current: DateFormat): { format: DateFormat; text: string; chosen: boolean }[] {
  const write = (format: DateFormat) => formatDateCell({ start: `${String(year)}-12-22` }, locale, undefined, format)
  const texts = [...new Set(DATE_FORMATS.map(write))]
  return texts.map((text) => ({ format: DATE_FORMATS.find((format) => write(format) === text)!, text, chosen: write(current) === text }))
}

/** A moment in the viewer's time zone. With `thisYear` it is short and leaves out that year. */
export function formatInstantCell(instant: number, locale: string, hour12?: boolean, thisYear?: number): string {
  const date = new Date(instant)
  if (thisYear !== undefined) return compactDate(date, date.getFullYear(), true, locale, hour12, thisYear)
  return dateFormatter(locale, { dateStyle: "medium", timeStyle: "short", hour12 }).format(date)
}
