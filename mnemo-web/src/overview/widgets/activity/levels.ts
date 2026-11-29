import type { ActivityDay } from "../../data/useDailyActivity"

// The empty rung is the neutral frame tone so missed days stay quiet.
export const LEVELS = ["bg-frame-active", "bg-tone-green/25", "bg-tone-green/45", "bg-tone-green/70", "bg-tone-green"] as const

export function levelFor(reviews: number, peak: number): number {
  if (reviews <= 0 || peak <= 0) return 0
  // 3.999 rather than 4 so only a day equal to the peak reaches the top rung.
  return Math.min(4, 1 + Math.floor((reviews / peak) * 3.999))
}

// Read in UTC since the keys are UTC days.
function weekdayOf(dayKey: string): number {
  return new Date(`${dayKey}T00:00:00Z`).getUTCDay()
}

export function toWeeks(days: readonly ActivityDay[]): (ActivityDay | null)[][] {
  if (days.length === 0) return []

  const padded: (ActivityDay | null)[] = [...new Array<null>(weekdayOf(days[0].day)).fill(null), ...days]
  const weeks: (ActivityDay | null)[][] = []
  for (let index = 0; index < padded.length; index += 7) weeks.push(padded.slice(index, index + 7))
  return weeks
}
