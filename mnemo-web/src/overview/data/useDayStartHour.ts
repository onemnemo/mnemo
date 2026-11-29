import { useStudyDay } from "../api"
import { DEFAULT_DAY_START_HOUR } from "../stats"

// Shared by every widget so a board never mixes two boundaries.
export function useDayStartHour(): number {
  return useStudyDay().data?.dayStartHour ?? DEFAULT_DAY_START_HOUR
}
