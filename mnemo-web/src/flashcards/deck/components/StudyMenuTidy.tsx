import { MenuItem, MenuSectionLabel, MenuSeparator, MenuSubMenu } from "@/components/ui/menu"
import { formatCount } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { isEmpty, type StudyMenuProps } from "../study-menu"

const count = (value: number | null) => (value === null ? undefined : formatCount(value))

/** The compact menu: Review and an Ahead submenu under one heading, Cram and Test under another. */
export function StudyMenuTidy({ deckId, reviewCount, cramDueCount, allCount, ahead3, ahead7, go }: StudyMenuProps) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  return (
    <>
      <MenuSectionLabel>{fc("StudyScheduledSectionHeader")}</MenuSectionLabel>
      <MenuItem
        icon="common/play"
        hint={fc("StudyMenuHintReview")}
        emphasis={reviewCount > 0}
        onSelect={() => go("flashcard-session", deckId, "review", "due")}
      >
        {fc("SessionReview")}
      </MenuItem>
      <MenuSubMenu label={fc("StudyChooserAhead")} icon="calendar-clock" hint={fc("StudyMenuHintAhead")}>
        <MenuSectionLabel>{fc("StudyAheadSectionHeader")}</MenuSectionLabel>
        <MenuItem hint={count(ahead3)} disabled={isEmpty(ahead3)} onSelect={() => go("flashcard-session", deckId, "ahead", "3")}>
          {fc("StudyAhead3Days")}
        </MenuItem>
        <MenuItem hint={count(ahead7)} disabled={isEmpty(ahead7)} onSelect={() => go("flashcard-session", deckId, "ahead", "7")}>
          {fc("StudyAhead7Days")}
        </MenuItem>
      </MenuSubMenu>
      <MenuSeparator />
      <MenuSectionLabel>{fc("StudyPracticeSectionHeader")}</MenuSectionLabel>
      <MenuSubMenu
        label={fc("SessionCram")}
        icon="common/repeat"
        hint={fc("StudyMenuHintCram")}
        emphasis={cramDueCount === 0}
      >
        <MenuSectionLabel>{fc("StudyCramSectionHeader")}</MenuSectionLabel>
        <MenuItem
          hint={formatCount(cramDueCount)}
          disabled={cramDueCount === 0}
          onSelect={() => go("flashcard-session", deckId, "cram", "due")}
        >
          {fc("StudyCramDueCards")}
        </MenuItem>
        <MenuItem
          hint={formatCount(allCount)}
          disabled={allCount === 0}
          onSelect={() => go("flashcard-session", deckId, "cram", "all")}
        >
          {fc("StudyCramAllCards")}
        </MenuItem>
      </MenuSubMenu>
      <MenuItem icon="common/pencil" hint={fc("StudyMenuHintTest")} onSelect={() => go("flashcard-test", deckId)}>
        {fc("SessionTest")}
      </MenuItem>
    </>
  )
}
