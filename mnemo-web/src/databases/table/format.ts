/** How a stored value is written in a cell. Pure: the locale is an input. */

import { formatNumber } from "../model/cell"
import type { DateValue } from "../model/date"
import type { PropertyConfig } from "../model/schema"

const WALL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/

/** Percent does not multiply. 50 shows as 50%. A currency without set decimals uses its usual ones. */
export function formatNumberCell(value: number, config: PropertyConfig | undefined, locale: string): string {
  const decimals = config?.decimals
  const grouped = config?.format === "commas"
  if (typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 5) {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: grouped,
    }).format(value)
  }
  if (grouped) return new Intl.NumberFormat(locale).format(value)
  return formatNumber(value)
}

function wallDate(text: string): { date: Date; hasTime: boolean } | null {
  const match = WALL.exec(text)
  if (!match) return null
  const date = new Date(0)
  date.setUTCFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  date.setUTCHours(Number(match[4] ?? 0), Number(match[5] ?? 0), 0, 0)
  return { date, hasTime: match[4] !== undefined }
}

function formatWall(text: string, locale: string, hour12: boolean | undefined): string {
  const wall = wallDate(text)
  if (!wall) return text
  return new Intl.DateTimeFormat(locale, {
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
export function formatDateCell(value: DateValue, locale: string, hour12?: boolean): string {
  const start = formatWall(value.start, locale, hour12)
  return value.end === undefined ? start : `${start} \u2192 ${formatWall(value.end, locale, hour12)}`
}

/** A moment in the viewer's time zone. With `thisYear` it is short and leaves out that year. */
export function formatInstantCell(instant: number, locale: string, hour12?: boolean): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hour12 }).format(new Date(instant))
}
