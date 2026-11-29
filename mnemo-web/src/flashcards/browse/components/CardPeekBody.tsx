import type { CSSProperties } from "react"

import type { CardAttachmentDto, CardDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { CardText } from "../../CardText"
import { cardAssetUrl, useImageFailure } from "../../editor/assets"

export function CardPeekBody({ card }: { card: CardDto }) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const front = card.attachments.filter((a) => a.side === "front")
  const back = card.attachments.filter((a) => a.side === "back")

  return (
    <>
      <CardSide label={fc("FieldFront")} text={card.front} attachments={front} />
      <CardSide label={fc("FieldBack")} text={card.back} attachments={back} />

      {card.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {card.tags.map((tag) => (
            <span key={tag} className="rounded-md bg-canvas-sunken px-2 py-0.5 text-[11.5px] text-ink-2">
              {tag}
            </span>
          ))}
        </div>
      ) : null}
    </>
  )
}

function CardSide({
  label,
  text,
  attachments,
}: {
  label: string
  text: string
  attachments: CardAttachmentDto[]
}) {
  return (
    <div>
      <p className="mb-1.5 text-[10.5px] font-semibold tracking-[0.05em] text-ink-3">{label}</p>
      <div className="chat-prose whitespace-pre-wrap" style={{ "--font-size-body-medium": "14px" } as CSSProperties}>
        <CardText>{text}</CardText>
      </div>
      {attachments.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {attachments.map((attachment) => (
            <CardAttachment key={attachment.id} attachment={attachment} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function CardAttachment({ attachment }: { attachment: CardAttachmentDto }) {
  const url = cardAssetUrl(attachment.assetId)
  const broken = useImageFailure(url)

  if (!attachment.assetId || !url || broken.failed) {
    return (
      <span className="flex max-w-[180px] items-center gap-1.5 rounded-full bg-canvas-sunken px-2.5 py-1 text-[11.5px] text-ink-2">
        <AppIcon name="common/image" size={12} className="shrink-0 text-ink-3" />
        <span className="truncate" title={attachment.displayName}>
          {attachment.displayName}
        </span>
      </span>
    )
  }

  return (
    <span
      className={cn(
        "flex h-16 w-24 items-center justify-center overflow-hidden rounded-lg bg-canvas-sunken shadow-[0_0_0_1px_var(--line-soft)]",
      )}
    >
      <img
        src={url}
        alt={attachment.displayName}
        loading="lazy"
        decoding="async"
        onError={broken.onError}
        title={attachment.caption ?? attachment.displayName}
        className="max-h-full max-w-full object-contain"
      />
    </span>
  )
}
