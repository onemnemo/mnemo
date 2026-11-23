import { MenuItem, MenuSectionLabel, MenuSeparator } from "@/components/ui/menu"
import { formatCount } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { aheadByLabel, isEmpty, type StudyMenuProps } from "../study-menu"

const count = (value: number | null) => (value === null ? undefined : formatCount(value))

/** Every row says what it does and what it will draw, so nothing hides behind a submenu. */
export function StudyMenuDescribed({ deckId, reviewCount, cramDueCount, allCount, ahead3, ahead7, go }: StudyMenuProps) {
  const t = useT()
  const language = useI18nStore((s) => s.language)
  const fc = (key: string, params?: Record<string, string>) => t("Flashcards", key, params)
  const now = new Date()
  const by3 = aheadByLabel(3, language, now)
  const by7 = aheadByLabel(7, language, now)
  const noCramDue = cramDueCount === 0

  return (
    <>
      <MenuSectionLabel>{fc("StudyScheduledSectionHeader")}</MenuSectionLabel>
      <MenuItem
        icon="common/play"
        emphasis
        description={fc("StudyMenuDescReview")}
        hint={formatCount(reviewCount)}
        disabled={reviewCount === 0}
        onSelect={() => go("flashcard-session", deckId, "review", "due")}
      >
        {fc("SessionReview")}
      </MenuItem>
      <MenuItem
        icon="calendar-clock"
        emphasis
        description={fc("StudyMenuDescAheadFormat", { 0: by3 })}
        hint={count(ahead3)}
        disabled={isEmpty(ahead3)}
        keyShortcuts="A"
        onSelect={() => go("flashcard-session", deckId, "ahead", "3")}
      >
        {fc("StudyAhead3DaysLabel")}
      </MenuItem>
      <MenuItem
        icon="calendar-clock"
        emphasis
        description={fc("StudyMenuDescAheadFormat", { 0: by7 })}
        hint={count(ahead7)}
        disabled={isEmpty(ahead7)}
        onSelect={() => go("flashcard-session", deckId, "ahead", "7")}
      >
        {fc("StudyAhead7DaysLabel")}
      </MenuItem>
      <MenuSeparator />
      <MenuSectionLabel>{fc("StudyPracticeOnlySectionHeader")}</MenuSectionLabel>
      <MenuItem
        icon="common/repeat"
        emphasis
        description={fc(noCramDue ? "StudyMenuDescCramDueNone" : "StudyMenuDescCramDue")}
        hint={formatCount(cramDueCount)}
        disabled={noCramDue}
        onSelect={() => go("flashcard-session", deckId, "cram", "due")}
      >
        {fc("StudyCramDueLabel")}
      </MenuItem>
      <MenuItem
        icon="common/repeat"
        emphasis
        description={fc("StudyMenuDescCramAll")}
        keyShortcuts="C"
        hint={formatCount(allCount)}
        disabled={allCount === 0}
        onSelect={() => go("flashcard-session", deckId, "cram", "all")}
      >
        {fc("StudyCramAllLabel")}
      </MenuItem>
      <MenuItem
        icon="common/pencil"
        emphasis
        description={fc("StudyMenuDescTest")}
        keyShortcuts="T"
        onSelect={() => go("flashcard-test", deckId)}
      >
        {fc("SessionTest")}
      </MenuItem>
      <div aria-hidden className="m-1 mt-1.5 flex gap-3.5 rounded-md bg-canvas-sunken px-2 py-[7px] text-[11.5px] text-ink-3">
        <Shortcut keys={fc("StudyMenuKeyEnter")} word={fc("StudyMenuKeyReview")} />
        <Shortcut keys={fc("StudyMenuHintAhead")} word={fc("StudyMenuKeyAhead")} />
        <Shortcut keys={fc("StudyMenuHintCram")} word={fc("StudyMenuKeyCram")} />
        <Shortcut keys={fc("StudyMenuHintTest")} word={fc("StudyMenuKeyTest")} />
      </div>
    </>
  )
}

function Shortcut({ keys, word }: { keys: string; word: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <kbd className="rounded-[5px] bg-canvas px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-2 shadow-[0_0_0_1px_var(--line)]">
        {keys}
      </kbd>
      {word}
    </span>
  )
}
