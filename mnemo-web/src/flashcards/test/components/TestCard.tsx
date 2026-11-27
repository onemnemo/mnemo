import type { CardDto, OcclusionDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { occlusionOf } from "@/flashcards/occlusion/card"
import { OcclusionAnswer } from "@/flashcards/occlusion/OcclusionAnswer"
import { OcclusionPanel } from "@/flashcards/occlusion/OcclusionPanel"
import { CardCorner } from "@/flashcards/session/components/CardCorner"
import { AnswerField } from "@/flashcards/session/components/card/AnswerField"
import { Label } from "@/flashcards/session/components/card/Label"
import { Prompt } from "@/flashcards/session/components/card/Prompt"
import { SLAB } from "@/flashcards/session/components/card/slab"
import { SlabCard } from "@/flashcards/session/components/card/SlabCard"
import { useCardScale } from "@/flashcards/session/components/card/useStudyCard"
import { YourAnswer } from "@/flashcards/session/components/card/YourAnswer"
import { promptText } from "@/flashcards/study"

interface TestCardProps {
  card: CardDto
  answer: string
  revealed: boolean
  canUndo: boolean
  onAnswerChange: (text: string) => void
  onReveal: () => void
  onEdit: () => void
  onFlag: () => void
  onUndo: () => void
}

/**
 * The test card: the prompt, a box to answer in, and once revealed the answer under what was
 * written. It never reveals on click, because the answer box has the focus and a stray click in it
 * would give the answer away mid-sentence.
 */
export function TestCard({ card, answer, revealed, onAnswerChange, ...rest }: TestCardProps) {
  const occlusion = occlusionOf(card)
  if (occlusion) {
    return (
      <OcclusionTestCard
        card={card}
        occlusion={occlusion}
        answer={answer}
        revealed={revealed}
        onAnswerChange={onAnswerChange}
        {...rest}
      />
    )
  }

  return <SlabCard card={card} revealed={revealed} test={{ answer, onAnswerChange }} {...rest} />
}

function OcclusionTestCard({
  card,
  occlusion,
  answer,
  revealed,
  canUndo,
  onAnswerChange,
  onReveal,
  onEdit,
  onFlag,
  onUndo,
}: TestCardProps & { occlusion: OcclusionDto & { imageAssetId: string } }) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const scale = useCardScale()

  return (
    <div
      data-card-surface
      style={scale}
      className={cn("sc-card group/card relative w-full shrink-0", SLAB.surface)}
    >
      <CardCorner isFlagged={card.isFlagged} canUndo={canUndo} onEdit={onEdit} onFlag={onFlag} onUndo={onUndo} />

      <div className={SLAB.upper}>
        <Prompt text={promptText(card)} size="m" filled={false} className="pr-24 pb-4" />
        <div className="basis-full">
          <OcclusionPanel key={card.id} card={card} occlusion={occlusion} revealed={revealed} />
        </div>
      </div>

      <div className={cn(SLAB.lower, "pt-7")}>
        <Label>{fc("TestYourAnswerLabel")}</Label>
        <div className="mt-2.5">
          {revealed ? (
            <YourAnswer text={answer} blank={fc("TestAnswerBlank")} />
          ) : (
            <AnswerField
              card={card}
              test={{ answer, onAnswerChange }}
              minRows={2}
              placeholder={fc("TestAnswerPlaceholder")}
              onReveal={onReveal}
              className="pb-2.5 shadow-[inset_0_-1px_0_var(--line)] focus:shadow-[inset_0_-1.5px_0_var(--ink-3)]"
            />
          )}
        </div>
        {/* The answer keeps its room while hidden, so the image box measured against the revealed card does not move. */}
        <div aria-hidden={!revealed} className={cn("mt-5", revealed ? "animate-rise" : "invisible")}>
          <Label className="mb-2">{fc("TestCorrectAnswerLabel")}</Label>
          <OcclusionAnswer label={card.back} back={occlusion.back} />
        </div>
      </div>
    </div>
  )
}
