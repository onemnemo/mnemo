import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Same thresholds as the desktop's DateDisplayService.
export function formatRelative(timestamp: string | Date, now: number, t: TranslateFn): string {
  const value = typeof timestamp === "string" ? new Date(timestamp).getTime() : timestamp.getTime()
  const diff = Math.max(0, now - value)

  if (diff < MINUTE) return t("Common", "JustNow")
  if (diff < HOUR) return ago(t, Math.floor(diff / MINUTE), MINUTES)
  if (diff < DAY) return ago(t, Math.floor(diff / HOUR), HOURS)

  const days = Math.floor(diff / DAY)
  if (days < 7) return ago(t, days, DAYS)
  if (days < 30) return ago(t, Math.floor(days / 7), WEEKS)
  if (days < 365) return ago(t, Math.floor(days / 30), MONTHS)
  return ago(t, Math.floor(days / 365), YEARS)
}

const MINUTES = { one: "MinutesAgoOne", many: "MinutesAgoMany" }
const HOURS = { one: "HoursAgoOne", many: "HoursAgoMany" }
const DAYS = { one: "DaysAgoOne", many: "DaysAgoMany" }
const WEEKS = { one: "WeeksAgoOne", many: "WeeksAgoMany" }
const MONTHS = { one: "MonthsAgoOne", many: "MonthsAgoMany" }
const YEARS = { one: "YearsAgoOne", many: "YearsAgoMany" }

function ago(t: TranslateFn, count: number, keys: { one: string; many: string }): string {
  return tPlural(t, "Common", keys, count)
}

const WEEK = 7 * DAY

// Mirrors DateDisplayService.FormatSmart. The cutoff uses the instant while the date shows in local time.
export function formatSmart(timestamp: string | Date, now: number, t: TranslateFn, locale: string): string {
  const value = typeof timestamp === "string" ? new Date(timestamp).getTime() : timestamp.getTime()
  if (Number.isNaN(value)) return ""
  return now - value < WEEK ? formatRelative(timestamp, now, t) : new Date(value).toLocaleDateString(locale)
}

export function formatDayHeading(date: Date, locale: string): string {
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric" }).format(date)
}
