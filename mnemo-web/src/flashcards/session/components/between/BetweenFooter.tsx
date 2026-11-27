import type { BetweenModel } from "@/flashcards/session/run"
import { useT } from "@/i18n/useT"

import { ActionHint, Hint, HintLine } from "../KeyHints"
import { RevealBar } from "../RevealBar"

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
      <RevealBar
        tone="solid"
        label={next ? fc("BetweenContinueWith", { 0: next.name }) : fc("BetweenBackToFlashcards")}
        keyLabel={next ? fc("StudyKeySpace") : fc("StudyKeyEnter")}
        onClick={next ? onContinue : onBack}
      />
      <HintLine>
        {next ? (
          <>
            <Hint keys="S">{fc("BetweenSkipHint", { 0: next.name })}</Hint>
            <ActionHint action="flashcards-session.close">{fc("BetweenStopHint")}</ActionHint>
          </>
        ) : (
          <ActionHint action="flashcards-session.close">{fc("BetweenCloseHint")}</ActionHint>
        )}
      </HintLine>
    </div>
  )
}
