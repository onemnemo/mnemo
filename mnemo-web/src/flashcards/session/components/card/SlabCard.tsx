import { useState } from "react"

import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { AttachmentCarousel } from "../AttachmentCarousel"
import { CardCorner } from "../CardCorner"
import { Answer } from "./Answer"
import { AnswerField } from "./AnswerField"
import { Label } from "./Label"
import { Prompt } from "./Prompt"
import { SLAB } from "./slab"
import { prefersReducedMotion, useStudyCard, type StudyCardProps } from "./useStudyCard"
import { YourAnswer } from "./YourAnswer"

const FRAME = { width: 624, height: 180 } as const

/** One filled slab pinned near the top. The answer opens inside it, in a lighter well in light and under a hairline in dark. */
export function SlabCard(props: StudyCardProps) {
  const { card, revealed, canUndo, test, onReveal, onEdit, onFlag, onUndo } = props
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const { root, answerRef, narrow, scale, parts, reveal } = useStudyCard(props)
  const [grown, setGrown] = useState<string | null>(null)
  const hasAnswer = parts.answer.length > 0 || parts.backImage
  const open = test !== undefined || (revealed && hasAnswer)
  // The well clips while it opens, then lets go so nothing inside is cut off.
  const free = test !== undefined || (open && (grown === card.id || prefersReducedMotion()))

  const answer = (
    <>
      <Answer paragraphs={parts.answer} size={parts.size} />
      {parts.backImage && (
        <div className="mt-5">
          <AttachmentCarousel key={`${card.id}-back`} attachments={card.attachments} side="back" frame={FRAME} />
        </div>
      )}
    </>
  )

  return (
    <div ref={root} style={scale} className="sc-card flex w-full flex-1 flex-col">
      <div
        onClick={reveal}
        className={cn(
          "group/card relative",
          SLAB.surface,
          !test && "cursor-pointer",
          narrow ? "mt-8 px-7 pt-7 pb-8" : parts.frontImage ? "mt-8 px-12 pt-10 pb-11" : "mt-[108px] px-12 pt-10 pb-11",
        )}
      >
        <CardCorner isFlagged={card.isFlagged} canUndo={canUndo} onEdit={onEdit} onFlag={onFlag} onUndo={onUndo} />

        <div key={`front-${card.id}`} className="sc-card-in">
          <Prompt text={parts.prompt} size={parts.size} filled={parts.filled} />
          {parts.frontImage && (
            <div className="mt-5">
              <AttachmentCarousel key={`${card.id}-front`} attachments={card.attachments} side="front" frame={FRAME} />
            </div>
          )}
        </div>

        {(test || hasAnswer) && (
          <div
            // Its own key: two siblings sharing the card id left old fronts mounted as the cards changed.
            key={`well-${card.id}`}
            className="sc-well"
            data-open={open}
            data-free={free}
            onTransitionEnd={(event) => {
              if (event.target === event.currentTarget && open) setGrown(card.id)
            }}
          >
            <div>
              <div
                ref={answerRef}
                className={cn(
                  SLAB.answerPanel,
                  test && !revealed && "focus-within:shadow-[0_0_0_1.5px_var(--solid)] dark:focus-within:border-ink-3 dark:focus-within:shadow-none",
                )}
              >
                {test ? (
                  <>
                    <Label className="mb-2">{fc("TestYourAnswerLabel")}</Label>
                    {revealed ? (
                      <YourAnswer text={test.answer} blank={fc("TestAnswerBlank")} />
                    ) : (
                      <AnswerField
                        card={card}
                        test={test}
                        minRows={3}
                        placeholder={fc("TestAnswerPlaceholder")}
                        onReveal={onReveal}
                      />
                    )}
                    {revealed && (
                      <div className="sc-well-fade mt-4 border-t border-line-soft pt-4">
                        <Label className="mb-2">{fc("TestCorrectAnswerLabel")}</Label>
                        {answer}
                      </div>
                    )}
                  </>
                ) : (
                  revealed && <div className="sc-well-fade">{answer}</div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
