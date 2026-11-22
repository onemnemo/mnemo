import type { CSSProperties } from "react"

import type { CardViewDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { CardText } from "@/flashcards/CardText"
import { cardAssetUrl, useImageFailure } from "@/flashcards/editor/assets"
import { occlusionOf } from "@/flashcards/occlusion/card"
import { answerText } from "@/flashcards/study"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { questionParts } from "./deck-cards"

const QUESTION_SIZE = { "--font-size-body-medium": "15px" } as CSSProperties
const ANSWER_SIZE = { "--font-size-body-medium": "13.5px" } as CSSProperties

/** One card in a peeked deck: the question to read and, quieter below it, the answer. */
export function DeckPeekCard({ view, onEdit }: { view: CardViewDto; onEdit: (cardId: string) => void }) {
  const t = useT()
  const label = t("Flashcards", "EditCard")
  const { card } = view
  const occlusion = occlusionOf(card)
  const answer = occlusion ? "" : answerText(card).trim()

  return (
    <div
      data-card-id={card.id}
      onDoubleClick={() => onEdit(card.id)}
      className={cn(
        "group/card relative -mx-3 rounded-lg px-3 py-3.5 transition-colors hover:bg-frame-hover",
        card.state === "suspended" && "opacity-55",
      )}
    >
      <div className="pr-9">
        <Question card={card} />
        {occlusion ? <OcclusionPicture assetId={occlusion.imageAssetId} name={card.front} /> : null}
        {answer ? (
          <div className="chat-prose mt-1.5 whitespace-pre-wrap text-ink-3!" style={ANSWER_SIZE}>
            <CardText>{answer}</CardText>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => onEdit(card.id)}
        title={label}
        aria-label={label}
        className={cn(
          "absolute top-2.5 right-2 grid size-7 place-items-center rounded-md text-ink-3 transition-opacity",
          "opacity-0 group-hover/card:opacity-100 hover:bg-frame-active hover:text-ink focus-visible:opacity-100",
        )}
      >
        <AppIcon name="common/pencil" size={14} />
      </button>
    </div>
  )
}

function Question({ card }: { card: CardViewDto["card"] }) {
  const parts = questionParts(card)
  const gapped = parts.some((part) => part.kind === "gap")

  return (
    <div className={cn("chat-prose whitespace-pre-wrap", gapped && "[&_p]:inline")} style={QUESTION_SIZE}>
      {parts.map((part, index) =>
        part.kind === "gap" ? (
          <span key={index} className="mx-0.5 rounded-md bg-canvas-sunken px-2.5 py-0.5 text-ink-3">
            {"…"}
          </span>
        ) : (
          <CardText key={index}>{part.value}</CardText>
        ),
      )}
    </div>
  )
}

function OcclusionPicture({ assetId, name }: { assetId: string; name: string }) {
  const url = cardAssetUrl(assetId)
  const broken = useImageFailure(url)
  if (!url || broken.failed) return null

  return (
    <img
      src={url}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={broken.onError}
      className="mt-2 max-h-44 max-w-full rounded-lg object-contain shadow-[0_0_0_1px_var(--line-soft)]"
    />
  )
}
