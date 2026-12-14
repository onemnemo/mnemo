import type { ForecastDayDto } from "@/api/types"
import type { navigate } from "@/app/router"
import type { IconName } from "@/components/icon/icon-registry"

export interface AheadCounts {
  /** Null while the forecast loads. No number shows instead of 0. */
  ahead3: number | null
  ahead7: number | null
}

export const NO_AHEAD: AheadCounts = { ahead3: null, ahead7: null }

/** A deck's forecast summed over the days after today. */
export function aheadCounts(days: readonly ForecastDayDto[] | undefined): AheadCounts {
  if (!days) return NO_AHEAD
  const within = (last: number) => days.slice(1, last + 1).reduce((sum, day) => sum + day.due, 0)
  return { ahead3: within(3), ahead7: within(7) }
}

export type StudyRoute = Parameters<typeof navigate>

export interface StudyItem {
  id: string
  icon: IconName
  labelKey: string
  count: number | null
  disabled: boolean
  shortcut?: string
  tooltipKey?: "StudyMenuAheadTip" | "StudyChipNoScheduleTip"
  separatorBefore?: boolean
  route: StudyRoute
}

export function studyMenuItems(deckId: string, reviewCount: number, allCount: number, { ahead3, ahead7 }: AheadCounts): StudyItem[] {
  return [
    {
      id: "review",
      icon: "common/play-filled",
      labelKey: "SessionReview",
      count: reviewCount,
      disabled: reviewCount === 0,
      route: ["flashcard-session", deckId, "review", "due"],
    },
    {
      id: "ahead3",
      icon: "calendar-days",
      labelKey: "StudyAhead3DaysLabel",
      count: ahead3,
      disabled: ahead3 === 0,
      shortcut: "a",
      tooltipKey: "StudyMenuAheadTip",
      route: ["flashcard-session", deckId, "ahead", "3"],
    },
    {
      id: "ahead7",
      icon: "calendar-days",
      labelKey: "StudyAhead7DaysLabel",
      count: ahead7,
      disabled: ahead7 === 0,
      tooltipKey: "StudyMenuAheadTip",
      route: ["flashcard-session", deckId, "ahead", "7"],
    },
    {
      id: "cram-due",
      icon: "common/repeat",
      labelKey: "StudyCramDueLabel",
      count: null,
      disabled: false,
      tooltipKey: "StudyChipNoScheduleTip",
      separatorBefore: true,
      route: ["flashcard-session", deckId, "cram", "due"],
    },
    {
      id: "cram-all",
      icon: "common/repeat",
      labelKey: "StudyCramAllLabel",
      count: allCount,
      disabled: allCount === 0,
      shortcut: "c",
      tooltipKey: "StudyChipNoScheduleTip",
      route: ["flashcard-session", deckId, "cram", "all"],
    },
    {
      id: "test",
      icon: "common/pencil",
      labelKey: "SessionTest",
      count: allCount,
      disabled: allCount === 0,
      shortcut: "t",
      tooltipKey: "StudyChipNoScheduleTip",
      route: ["flashcard-test", deckId],
    },
  ]
}
