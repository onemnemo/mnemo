import { MenuItem, MenuSeparator } from "@/components/ui/menu"
import { formatCount } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { isEmpty, type StudyMenuProps } from "../study-menu"

const count = (value: number | null) => (value === null ? undefined : formatCount(value))

/** One flat list: what is scheduled, then the practice modes, each with the cards it would draw. */
export function StudyMenu({ deckId, reviewCount, cramDueCount, allCount, ahead3, ahead7, go }: StudyMenuProps) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const aheadTip = fc("StudyMenuAheadTip")
  const cramTip = fc("StudyChipNoScheduleTip")

  return (
    <>
      <MenuItem
        icon="common/play"
        hint={formatCount(reviewCount)}
        disabled={reviewCount === 0}
        onSelect={() => go("flashcard-session", deckId, "review", "due")}
      >
        {fc("SessionReview")}
      </MenuItem>
      <MenuItem
        icon="calendar-days"
        tooltip={aheadTip}
        hint={count(ahead3)}
        disabled={isEmpty(ahead3)}
        keyShortcuts="A"
        onSelect={() => go("flashcard-session", deckId, "ahead", "3")}
      >
        {fc("StudyAhead3DaysLabel")}
      </MenuItem>
      <MenuItem
        icon="calendar-days"
        tooltip={aheadTip}
        hint={count(ahead7)}
        disabled={isEmpty(ahead7)}
        onSelect={() => go("flashcard-session", deckId, "ahead", "7")}
      >
        {fc("StudyAhead7DaysLabel")}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        icon="common/repeat"
        tooltip={cramTip}
        hint={formatCount(cramDueCount)}
        disabled={cramDueCount === 0}
        onSelect={() => go("flashcard-session", deckId, "cram", "due")}
      >
        {fc("StudyCramDueLabel")}
      </MenuItem>
      <MenuItem
        icon="common/repeat"
        tooltip={cramTip}
        hint={formatCount(allCount)}
        disabled={allCount === 0}
        keyShortcuts="C"
        onSelect={() => go("flashcard-session", deckId, "cram", "all")}
      >
        {fc("StudyCramAllLabel")}
      </MenuItem>
      <MenuItem
        icon="common/pencil"
        tooltip={cramTip}
        hint={formatCount(allCount)}
        disabled={allCount === 0}
        keyShortcuts="T"
        onSelect={() => go("flashcard-test", deckId)}
      >
        {fc("SessionTest")}
      </MenuItem>
    </>
  )
}
