import { useRef, useState, type KeyboardEvent } from "react"

import { formatCount, tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { DISABLED, FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

import { Kbd } from "../../session/components/KeyHints"
import { aheadByLabel, isEmpty, type StudyMenuProps } from "../study-menu"

type Mode = "review" | "ahead" | "cram" | "test"
const MODES: readonly Mode[] = ["review", "ahead", "cram", "test"]
const MODE_NAME = { review: "SessionReview", ahead: "StudyChooserAhead", cram: "SessionCram", test: "SessionTest" } as const
const MODE_HELP = {
  review: "StudyChooserReviewHelp",
  ahead: "StudyChooserAheadHelp",
  cram: "StudyChooserCramHelp",
  test: "StudyChooserTestHelp",
} as const

interface Choice {
  id: string
  name: string
  count: number | null
  sub: string
}

/** One panel for the four ways to study: pick a mode, pick a size, press Start. Nothing starts until you do. */
export function StudyChooser({ deckId, reviewCount, cramDueCount, allCount, ahead3, ahead7, go }: StudyMenuProps) {
  const t = useT()
  const language = useI18nStore((s) => s.language)
  const fc = (key: string, params?: Record<string, string>) => t("Flashcards", key, params)
  const now = new Date()

  // The defaults follow the counts, which may arrive after the panel opens. A click replaces them.
  const [modeChoice, setMode] = useState<Mode | null>(null)
  const [aheadChoice, setAheadPick] = useState<string | null>(null)
  const [cramChoice, setCramPick] = useState<string | null>(null)
  const mode = modeChoice ?? (reviewCount === 0 && ((ahead3 ?? 0) > 0 || (ahead7 ?? 0) > 0) ? "ahead" : "review")
  const aheadPick = aheadChoice ?? (ahead3 === 0 && (ahead7 ?? 0) > 0 ? "7" : "3")
  const cramPick = cramChoice ?? (cramDueCount === 0 && allCount > 0 ? "all" : "due")
  const tabs = useRef<(HTMLButtonElement | null)[]>([])

  const aheadChoices: Choice[] = [
    { id: "3", name: fc("StudyAhead3Days"), count: ahead3, sub: fc("StudyChooserAheadSubFormat", { 0: aheadByLabel(3, language, now) }) },
    { id: "7", name: fc("StudyAhead7Days"), count: ahead7, sub: fc("StudyChooserAheadSubFormat", { 0: aheadByLabel(7, language, now) }) },
  ]
  const cramChoices: Choice[] = [
    { id: "due", name: fc("StudyCramDueCards"), count: cramDueCount, sub: fc(cramDueCount === 0 ? "StudyChooserNothingDue" : "StudyChooserShuffled") },
    { id: "all", name: fc("StudyCramAllCards"), count: allCount, sub: fc("StudyChooserShuffled") },
  ]
  const choices = mode === "ahead" ? aheadChoices : mode === "cram" ? cramChoices : []
  const pick = mode === "ahead" ? aheadPick : cramPick
  const setPick = mode === "ahead" ? setAheadPick : setCramPick

  const chosen = choices.find((choice) => choice.id === pick)
  const count = mode === "review" ? reviewCount : mode === "test" ? null : (chosen?.count ?? null)
  const canStart = mode === "test" || (count !== null && count > 0)

  const startLabel = (): string => {
    if (mode === "test") return fc("StudyChooserStartTest")
    if (count === null) return fc(MODE_NAME[mode])
    const keys = {
      review: { one: "StudyChooserStartReviewOne", many: "StudyChooserStartReviewMany" },
      ahead: { one: "StudyChooserStartAheadOne", many: "StudyChooserStartAheadMany" },
      cram: { one: "StudyChooserStartCramOne", many: "StudyChooserStartCramMany" },
    }[mode]
    return tPlural(t, "Flashcards", keys, count)
  }

  const start = (chosenId?: string) => {
    const id = chosenId ?? pick
    const startable = chosenId ? !isEmpty(choices.find((choice) => choice.id === id)?.count ?? null) : canStart
    if (!startable) return
    if (mode === "review") go("flashcard-session", deckId, "review", "due")
    else if (mode === "ahead") go("flashcard-session", deckId, "ahead", id)
    else if (mode === "cram") go("flashcard-session", deckId, "cram", id)
    else go("flashcard-test", deckId)
  }

  const onRadioKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = choices[(index + step + choices.length) % choices.length]
    if (!next || isEmpty(next.count)) return
    setPick(next.id)
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-choice="${next.id}"]`)?.focus()
  }

  const onTabKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = (index + step + MODES.length) % MODES.length
    setMode(MODES[next]!)
    tabs.current[next]?.focus()
  }

  const onPanelKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    const radio = (event.target as HTMLElement).closest<HTMLElement>("[data-choice]")
    if (radio) setPick(radio.dataset.choice!)
    start(radio?.dataset.choice)
  }

  return (
    <div className="grid gap-3 p-2" onKeyDown={onPanelKey}>
      <div role="tablist" aria-label={fc("StudyChooserLabel")} className="grid h-8 grid-cols-4 gap-0.5 rounded-lg bg-canvas-sunken p-0.5">
        {MODES.map((value, index) => (
          <button
            key={value}
            ref={(el) => {
              tabs.current[index] = el
            }}
            type="button"
            role="tab"
            id={`study-tab-${value}`}
            aria-controls="study-panel"
            aria-selected={mode === value}
            tabIndex={mode === value ? 0 : -1}
            onClick={() => setMode(value)}
            onKeyDown={(event) => onTabKey(event, index)}
            className={cn(FOCUS, "rounded-md text-[13px] font-medium text-ink-3 hover:text-ink aria-selected:bg-surface-float aria-selected:text-ink aria-selected:shadow-[0_0_0_1px_var(--line)]")}
          >
            {fc(MODE_NAME[value])}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="study-panel" aria-labelledby={`study-tab-${mode}`} className="grid gap-3">
        <p className="text-[12.5px] leading-[1.45] text-ink-3">{fc(MODE_HELP[mode])}</p>

        {choices.length > 0 ? (
          <div role="radiogroup" aria-label={fc(MODE_NAME[mode])} className="grid grid-cols-2 gap-2">
            {choices.map((choice, index) => (
              <button
                key={choice.id}
                type="button"
                role="radio"
                data-choice={choice.id}
                tabIndex={pick === choice.id ? 0 : -1}
                onKeyDown={(event) => onRadioKey(event, index)}
                aria-checked={pick === choice.id}
                disabled={isEmpty(choice.count)}
                onClick={() => setPick(choice.id)}
                className={cn(
                  FOCUS,
                  DISABLED,
                  "grid content-start gap-0.5 rounded-lg px-3 py-2.5 text-left",
                  pick === choice.id ? "shadow-[0_0_0_1.5px_var(--solid)]" : "shadow-[0_0_0_1px_var(--line)]",
                )}
              >
                <span className="text-[12.5px] font-medium text-ink-2">{choice.name}</span>
                <span className="text-[20px] leading-tight font-[650] tracking-[-0.012em] text-ink tabular-nums">
                  {choice.count === null ? "" : formatCount(choice.count)}
                </span>
                <span className="text-[12px] text-ink-3">{choice.sub}</span>
              </button>
            ))}
          </div>
        ) : null}

      </div>

      <button
        type="button"
        onClick={() => start()}
        disabled={!canStart}
        className={cn(FOCUS, DISABLED, "flex h-8 items-center justify-center gap-2 rounded-lg bg-solid text-[13.5px] font-medium text-solid-fg transition-colors hover:bg-solid-hover")}
      >
        {startLabel()}
        <span className="[&_kbd]:bg-solid-fg/15 [&_kbd]:text-solid-fg">
          <Kbd>{fc("StudyMenuKeyEnter")}</Kbd>
        </span>
      </button>
    </div>
  )
}
