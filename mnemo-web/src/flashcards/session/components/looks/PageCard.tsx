import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { CardCorner } from "../CardCorner"
import { Answer, AnswerField, CardImages, Label, Prompt, YourAnswer } from "./parts"
import { stepDown, useLook, type LookCardProps } from "./look-state"

const FRAME = { width: 600, height: 200 } as const

/** No card at all: the prompt set on the canvas at a fixed height, the answer following under a quiet label. */
export function PageCard(props: LookCardProps) {
  const { card, revealed, canUndo, test, onReveal, onEdit, onFlag, onUndo } = props
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const { root, answerRef, narrow, scale, parts, reveal } = useLook(props)
  const size = narrow ? stepDown(parts.size) : parts.size
  const hasAnswer = parts.answer.length > 0 || parts.backImage
  // A short text-only front reads as a headword, so it is centred and set a step larger.
  const centered = !narrow && !parts.frontImage && parts.size === "s"
  const shortAnswer = centered && !parts.backImage && parts.answer.length <= 1 && (parts.answer[0]?.length ?? 0) <= 140
  const answerLabel = parts.filled ? fc("StudyCardExtraLabel") : fc("StudyCardAnswerLabel")

  const answer = (
    <>
      <Answer paragraphs={parts.answer} size={size} />
      {parts.backImage && (
        <div className="mt-5">
          <CardImages card={card} side="back" frame={FRAME} />
        </div>
      )}
    </>
  )

  return (
    <div
      ref={root}
      data-card-look="page"
      style={scale}
      onClick={reveal}
      className={cn(
        "sc-look sc-page group/card relative w-full flex-1",
        !test && "cursor-pointer",
        narrow ? "pt-8" : parts.frontImage ? "pt-14" : "pt-36",
      )}
    >
      <CardCorner
        isFlagged={card.isFlagged}
        canUndo={canUndo}
        onEdit={onEdit}
        onFlag={onFlag}
        onUndo={onUndo}
        className={cn("right-0", narrow ? "top-7" : parts.frontImage ? "top-[52px]" : "top-[140px]")}
      />

      <div key={card.id} className={cn("sc-card-in", !centered && "max-w-[600px]")}>
        <Prompt
          text={parts.prompt}
          size={size}
          filled={parts.filled}
          endPad={narrow ? 96 : undefined}
          className={centered ? "sc-centered" : undefined}
        />
        {parts.frontImage && (
          <div className="mt-6">
            <CardImages card={card} side="front" frame={FRAME} />
          </div>
        )}

        {test && (
          <div className={cn("mt-10", centered && "mx-auto max-w-[600px] text-left")}>
            <Label>{fc("TestYourAnswerLabel")}</Label>
            <div className="mt-2.5">
              {revealed ? (
                <YourAnswer text={test.answer} blank={fc("TestAnswerBlank")} />
              ) : (
                <AnswerField
                  card={card}
                  test={test}
                  placeholder={fc("TestAnswerPlaceholder")}
                  onReveal={onReveal}
                  className="pb-2.5 shadow-[inset_0_-1px_0_var(--line)] focus:shadow-[inset_0_-1.5px_0_var(--ink-3)]"
                />
              )}
            </div>
          </div>
        )}
      </div>

      {revealed && (test || hasAnswer) && (
        <div
          ref={answerRef}
          className={cn(
            "animate-rise max-w-[600px]",
            parts.frontImage ? "mt-8 border-t border-line pt-8" : "mt-10",
            centered && "mx-auto",
            shortAnswer && !test && "text-center",
          )}
        >
          <Label>{test ? fc("TestCorrectAnswerLabel") : answerLabel}</Label>
          <div className="mt-2.5">{answer}</div>
        </div>
      )}
    </div>
  )
}
