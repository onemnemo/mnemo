import type { CardDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { occlusionOf } from "../../occlusion/card"
import { OcclusionAnswer } from "../../occlusion/OcclusionAnswer"
import { OcclusionPanel } from "../../occlusion/OcclusionPanel"
import { useCardLook } from "../../session/card-look"
import { CardCorner } from "../../session/components/CardCorner"
import { CardLook } from "../../session/components/looks/CardLook"
import { occlusionDress } from "../../session/components/looks/occlusion-look"
import { useCardScale } from "../../session/components/looks/look-state"
import { AnswerField, Label, Prompt, YourAnswer } from "../../session/components/looks/parts"
import { promptText } from "../../study"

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
 * would give the answer away mid-sentence. The active study card look draws it.
 */
export function TestCard({ card, answer, revealed, onAnswerChange, ...rest }: TestCardProps) {
  const occlusion = occlusionOf(card)
  if (occlusion) {
    return (
      <OcclusionTestCard card={card} answer={answer} revealed={revealed} onAnswerChange={onAnswerChange} {...rest} />
    )
  }

  return <CardLook card={card} revealed={revealed} test={{ answer, onAnswerChange }} {...rest} />
}

function OcclusionTestCard({
  card,
  answer,
  revealed,
  canUndo,
  onAnswerChange,
  onReveal,
  onEdit,
  onFlag,
  onUndo,
}: TestCardProps) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const look = useCardLook()
  const dress = occlusionDress(look)
  const scale = useCardScale()
  const occlusion = occlusionOf(card)
  if (!occlusion) return null

  return (
    <div
      data-card-surface
      style={scale}
      className={cn("sc-look group/card relative w-full shrink-0", `sc-${look}`, dress.outer)}
    >
      <CardCorner isFlagged={card.isFlagged} canUndo={canUndo} onEdit={onEdit} onFlag={onFlag} onUndo={onUndo} />

      <div className={dress.upper}>
        <Prompt text={promptText(card)} size="m" filled={false} className="pr-24 pb-4" />
        <div className={cn("basis-full", dress.stage)}>
          <OcclusionPanel key={card.id} card={card} occlusion={occlusion} revealed={revealed} />
        </div>
      </div>

      <div className={cn(dress.lower || "pt-8", look === "slab" && "pt-7")}>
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
