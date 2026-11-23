import { useT } from "@/i18n/useT"

import { useBetweenLook } from "../../between-look"
import type { BetweenModel } from "../../run"
import { Hint } from "../KeyHints"
import { BetweenLedger } from "./BetweenLedger"
import { BetweenScorecard } from "./BetweenScorecard"
import { BetweenSet } from "./BetweenSet"
import type { BetweenProps } from "./parts"

/** What fills the middle of the study screen between two decks, in the look the reader chose. */
export function BetweenDecks(props: BetweenProps) {
  const look = useBetweenLook()
  return (
    <div data-between={look} className="scroll-thin flex min-h-0 w-full max-w-[720px] flex-1 flex-col overflow-y-auto py-6">
      <div className="my-auto">
        {look === "scorecard" ? (
          <BetweenScorecard {...props} />
        ) : look === "ledger" ? (
          <BetweenLedger {...props} />
        ) : (
          <BetweenSet {...props} />
        )}
      </div>
    </div>
  )
}

/** The wide bar under the screen, and the keys it answers to. */
export function BetweenFooter({
  model,
  onContinue,
  onBack,
}: {
  model: BetweenModel
  onContinue: () => void
  onBack: () => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const next = model.next

  return (
    <div className="flex w-full max-w-[720px] shrink-0 flex-col gap-3 pb-8">
      <button
        type="button"
        onClick={next ? onContinue : onBack}
        className="flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-solid text-[14px] font-medium text-solid-fg transition-colors hover:bg-solid-hover"
      >
        <span className="min-w-0 truncate">
          {next ? fc("BetweenContinueWith", { 0: next.name }) : fc("BetweenBackToFlashcards")}
        </span>
        <span aria-hidden className="shrink-0 rounded-[5px] bg-solid-fg/15 px-1.5 py-0.5 text-[11px] font-medium">
          {next ? fc("StudyKeySpace") : fc("StudyKeyEnter")}
        </span>
      </button>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
        {next ? (
          <>
            <Hint keys="S">{fc("BetweenSkipHint", { 0: next.name })}</Hint>
            <Hint keys="Esc">{fc("BetweenStopHint")}</Hint>
          </>
        ) : (
          <Hint keys="Esc">{fc("BetweenCloseHint")}</Hint>
        )}
      </div>
    </div>
  )
}
