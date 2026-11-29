import type { ActivityDay } from "../../data/useDailyActivity"

export interface StreakSummary {
  current: number
  best: number
  studiedToday: boolean
}

// Today counts as open. The run ends only once a whole day goes by unstudied.
export function summarizeStreak(days: readonly ActivityDay[]): StreakSummary {
  let best = 0
  let run = 0
  for (const day of days) {
    run = day.reviews > 0 ? run + 1 : 0
    if (run > best) best = run
  }

  const studiedToday = (days.at(-1)?.reviews ?? 0) > 0
  // An empty today is skipped and not counted as a break. The run covers finished days.
  let index = studiedToday ? days.length - 1 : days.length - 2
  let current = 0
  for (; index >= 0; index--) {
    if (days[index].reviews === 0) break
    current++
  }

  return { current, best, studiedToday }
}
