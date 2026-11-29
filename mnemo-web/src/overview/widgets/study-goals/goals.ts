// A weekly window is seven daily targets and seven daily windows of data.
export const WEEK_DAYS = 7

export interface StudyGoalTotals {
  cards: number
  sessions: number
  minutes: number
}

export interface StudyGoalTargets {
  cards: number
  sessions: number
  minutes: number
}

export interface StudyGoal {
  titleKey: string
  completed: number
  target: number
  percent: number
}

export interface StudyGoalOptions {
  weekly: boolean
  minutesFirst: boolean
  // Per day. A weekly window scales them by seven rather than storing a second set.
  targets: StudyGoalTargets
}

function goal(titleKey: string, completed: number, target: number): StudyGoal {
  // The bar is capped but the count is not. A good week still shows its real number.
  return { titleKey, completed, target, percent: Math.min(100, (completed / target) * 100) }
}

// The settings bag is stored text. A zero or NaN must not reach the division.
function usable(target: number): number {
  return Number.isFinite(target) ? Math.max(1, Math.round(target)) : 1
}

export function buildStudyGoals(totals: StudyGoalTotals, options: StudyGoalOptions): StudyGoal[] {
  const scale = options.weekly ? WEEK_DAYS : 1
  const { targets } = options

  const cards = goal("CardsReviewed", totals.cards, usable(targets.cards) * scale)
  const sessions = goal("SessionsCompleted", totals.sessions, usable(targets.sessions) * scale)
  const minutes = goal("MinutesStudied", totals.minutes, usable(targets.minutes) * scale)

  return options.minutesFirst ? [minutes, cards, sessions] : [cards, sessions, minutes]
}
