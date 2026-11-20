const DAY = 24 * 60 * 60 * 1000

/** Midnight-based day number in `timeZone`, so two instants on one calendar day compare equal. */
function dayNumber(ms: number, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(ms)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return Math.round(Date.UTC(pick("year"), pick("month") - 1, pick("day")) / DAY)
}

function year(ms: number, timeZone: string | undefined): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(ms))
}

/** "Today 09:12", "Yesterday", then a short date like "Nov 12" with the year only when it is not this year. */
export function formatDeleted(value: string | Date, now: number, locale: string, timeZone?: string): string {
  const ms = typeof value === "string" ? new Date(value).getTime() : value.getTime()
  if (Number.isNaN(ms)) return ""

  const ago = dayNumber(now, timeZone) - dayNumber(ms, timeZone)
  if (ago <= 0) return `${relativeWord(0, locale)} ${clock(ms, locale, timeZone)}`
  if (ago === 1) return relativeWord(-1, locale)

  const sameYear = year(ms, timeZone) === year(now, timeZone)
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(ms)
}

function relativeWord(days: 0 | -1, locale: string): string {
  const word = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day")
  return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1)
}

function clock(ms: number, locale: string, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms)
}
