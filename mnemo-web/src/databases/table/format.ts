/** How a stored value is written in a cell. Pure: the locale is an input. */

import { formatNumber } from "../model/cell"
import type { DateValue } from "../model/date"
import type { PropertyConfig } from "../model/schema"

const WALL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/

/** The number formats the host stores, append only. Anything else reads as plain. */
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

/** The property's currency code, when it has the form `Intl` takes. */
export function currencyOf(config: PropertyConfig | undefined): string | undefined {
  return /^[A-Z]{3}$/.test(config?.currency ?? "") ? config?.currency : undefined
}

/** What would read as a part of the number in front of the unit. */
export const NOT_A_UNIT_START = /^[\p{Nd}+\-\u2212.,\s]+/u

export function unitOf(config: PropertyConfig | undefined): string | undefined {
  const unit = config?.unit ?? ""
  return unit === "" || NOT_A_UNIT_START.test(unit) ? undefined : unit
}

export function dateFormatOf(config: PropertyConfig | undefined): DateFormat {
  const format = config?.format
  return (DATE_FORMATS as readonly string[]).includes(format ?? "") ? (format as DateFormat) : "medium"
}

/** Decimals when the property sets 0 to 5, otherwise undefined: the number shows as stored. */
export function decimalsOf(config: PropertyConfig | undefined): number | undefined {
  const decimals = config?.decimals
  return typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 5 ? decimals : undefined
}

/**
 * The number without the digits binary arithmetic leaves at the end: 15 significant digits is what a
 * double always holds, so 0.1 + 0.2 reads 0.3. For showing only, never for storing. A whole number
 * keeps all of its digits.
 */
export function tidyNumber(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toPrecision(15))
}

/** What `make` gives for a locale, made once. The formatters behind it cost far more to build than to use, and a paste reads every value. */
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

/**
 * The number as the property asks for it. Percent shows the stored number with a percent sign: 50 is 50%.
 * A currency without set decimals takes the usual ones of that currency.
 */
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
 * Day and short month, with the year when it is not `thisYear`. The fields are named one by one, because the
 * medium style is all digits in some languages and has no form without the year.
 */
function compactDate(date: Date, year: number, hasTime: boolean, locale: string, hour12: boolean | undefined, thisYear: number, timeZone?: string): string {
  // The 24 hour clock keeps its leading zero, as the table writes it.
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
    // Joined here, because Intl puts a word between a long date and its time, which a paste would have to know.
    return `${day} ${dateFormatter(locale, { timeStyle: "short", hour12, timeZone: "UTC" }).format(wall.date)}`
  }
  if (thisYear !== undefined) return compactDate(wall.date, wall.date.getUTCFullYear(), wall.hasTime, locale, hour12, thisYear, "UTC")
  return dateFormatter(locale, {
    dateStyle: "medium",
    ...(wall.hasTime ? { timeStyle: "short", hour12 } : {}),
    // The stored text is a wall time, so it is written back in the zone it was read in.
    timeZone: "UTC",
  }).format(wall.date)
}

/**
 * A day or a wall time in the property's date format, with the time when there is one, and the end of a range.
 * With `thisYear` the medium format is short, and medium and long leave that year out.
 */
export function formatDateCell(value: DateValue, locale: string, hour12?: boolean, format: DateFormat = "medium", thisYear?: number): string {
  const start = formatWall(value.start, locale, hour12, format, thisYear)
  return value.end === undefined ? start : `${start} \u2192 ${formatWall(value.end, locale, hour12, format, thisYear)}`
}

/** The date formats to choose from, each written as a day late in `year`. One that reads as an earlier one is left out. */
export function dateFormatChoices(locale: string, year: number, current: DateFormat): { format: DateFormat; text: string; chosen: boolean }[] {
  const write = (format: DateFormat) => formatDateCell({ start: `${String(year)}-12-22` }, locale, undefined, format)
  const texts = [...new Set(DATE_FORMATS.map(write))]
  return texts.map((text) => ({ format: DATE_FORMATS.find((format) => write(format) === text)!, text, chosen: write(current) === text }))
}

/** A moment, in the viewer's own zone. With `thisYear` it is short, and leaves that year out. */
export function formatInstantCell(instant: number, locale: string, hour12?: boolean, thisYear?: number): string {
  const date = new Date(instant)
  if (thisYear !== undefined) return compactDate(date, date.getFullYear(), true, locale, hour12, thisYear)
  return dateFormatter(locale, { dateStyle: "medium", timeStyle: "short", hour12 }).format(date)
}
