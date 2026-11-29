import type { TranslateFn } from "@/i18n/types"

const NS = "UsageSummary"

const MINUTE = 60
const HOUR = 3600

export function formatCount(value: number, locale: string): string {
  return value.toLocaleString(locale)
}

export function formatDuration(seconds: number, t: TranslateFn): string {
  if (seconds <= 0) return "0"
  if (seconds < MINUTE) return t(NS, "DurationSeconds", { 0: seconds })
  if (seconds < HOUR) return t(NS, "DurationMinutes", { 0: Math.floor(seconds / MINUTE) })

  const hours = Math.floor(seconds / HOUR)
  const minutes = Math.floor((seconds % HOUR) / MINUTE)

  return minutes > 0
    ? t(NS, "DurationHoursMinutes", { 0: hours, 1: minutes })
    : t(NS, "DurationHours", { 0: hours })
}
