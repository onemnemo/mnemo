import type { StudySessionDto } from "@/api/types"

export function isAllCaughtUp(session: StudySessionDto): boolean {
  return session.startedEmpty && session.isFinished && session.mode === "review"
}

export const AHEAD_DAYS = [3, 7] as const

export function aheadDaysOf(mode: string | undefined, scope: string | undefined): number | null {
  if (mode !== "ahead") return null
  const days = Number(scope)
  return AHEAD_DAYS.find((allowed) => allowed === days) ?? null
}

export function isActive(session: StudySessionDto | null): boolean {
  return session?.current != null
}
