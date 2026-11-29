import type { StatValueDto } from "@/api/types"

export function readInt(fields: Record<string, StatValueDto> | undefined, key: string): number {
  const value = fields?.[key]
  if (value?.type !== "integer") return 0

  // Integers arrive as strings. Number() can lose precision past 2^53, which no count here reaches.
  const parsed = Number(value.value)
  return Number.isFinite(parsed) ? parsed : 0
}

// The wire value always has a UTC offset. Parsing then ignores the reader's zone.
export function readDateTime(fields: Record<string, StatValueDto> | undefined, key: string): number | undefined {
  const value = fields?.[key]
  if (value?.type !== "dateTime") return undefined

  const parsed = Date.parse(value.value)
  return Number.isNaN(parsed) ? undefined : parsed
}

// Assumed until the host answers.
export const DEFAULT_DAY_START_HOUR = 4

export function studyDayKey(instant: Date, dayStartHour: number): string {
  // Wall clock arithmetic on a UTC copy so DST cannot shift it.
  const shifted = Date.UTC(
    instant.getFullYear(),
    instant.getMonth(),
    instant.getDate(),
    instant.getHours() - clampDayStartHour(dayStartHour),
    instant.getMinutes(),
  )
  return new Date(shifted).toISOString().slice(0, 10)
}

// N counts today plus the previous N minus 1 days.
export function studyDayWindow(days: number, now: Date, dayStartHour: number): { from: string; to: string } {
  // A stored setting can hold any value so the window is floored at one day.
  const span = Math.max(1, Math.trunc(days))
  const to = studyDayKey(now, dayStartHour)

  return { from: dayKeyBefore(to, span - 1), to }
}

export function dayKeyBefore(dayKey: string, daysBack: number): string {
  const day = new Date(`${dayKey}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - daysBack)
  return day.toISOString().slice(0, 10)
}

function clampDayStartHour(hour: number): number {
  if (!Number.isFinite(hour)) return DEFAULT_DAY_START_HOUR
  return Math.min(23, Math.max(0, Math.trunc(hour)))
}
