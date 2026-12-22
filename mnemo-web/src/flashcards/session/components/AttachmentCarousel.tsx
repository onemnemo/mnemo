import { useState } from "react"
import { Dialog } from "radix-ui"

import type { CardAttachmentDto, CardSide } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { cardAssetUrl, useImageFailure } from "@/flashcards/editor/assets"
import { useFocusReturn } from "@/lib/return-focus"

import { forSide } from "./attachment-side"

export interface ImageFrame {
  width: number
  height: number
}

/** Mount it keyed on the card id so the carousel starts at the first image. */
export function AttachmentCarousel({
  attachments,
  side,
  frame,
}: {
  attachments: CardAttachmentDto[]
  side: CardSide
  frame: ImageFrame
}) {
  const [index, setIndex] = useState(0)
  const items = forSide(attachments, side)

  if (items.length === 0) return null

  const many = items.length > 1
  const current = items[Math.min(index, items.length - 1)]
  const go = (delta: number) => setIndex((i) => (i + delta + items.length) % items.length)

  return (
    <figure className="group/fig w-full shrink-0" style={{ maxWidth: frame.width }}>
      <Frame attachment={current} index={index} total={items.length} many={many} frame={frame} onStep={go} />

      {(many || current.caption) && (
        <figcaption className="mt-2 flex items-center justify-center gap-2">
          {many && (
            <span className="flex items-center gap-1">
              {items.map((item, i) => (
                <button
                  key={`${item.assetId}-${i}`}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={item.displayName}
                  aria-current={i === index}
                  className={cn(
                    "size-1.5 rounded-full transition-colors",
                    i === index ? "bg-ink-2" : "bg-ink-3/35 hover:bg-ink-3",
                  )}
                />
              ))}
            </span>
          )}
          {current.caption && <span className="truncate text-[11.5px] text-ink-3">{current.caption}</span>}
        </figcaption>
      )}
    </figure>
  )
}

function Frame({
  attachment,
  index,
  total,
  many,
  frame,
  onStep,
}: {
  attachment: CardAttachmentDto
  index: number
  total: number
  many: boolean
  frame: ImageFrame
  onStep: (delta: number) => void
}) {
  const t = useT()
  const url = cardAssetUrl(attachment.assetId)
  const broken = useImageFailure(url)
  const [zoomed, setZoomed] = useState(false)
  const { height } = frame
  const shape = "sc-frame rounded-lg bg-[var(--paper)] shadow-[0_0_0_1px_var(--line)]"

  if (!url || broken.failed) {
    // The file may sit outside the managed images folder or be gone.
    return (
      <div
        className={cn("grid place-items-center overflow-hidden", shape)}
        style={{ height }}
      >
        <AppIcon name="common/image" size={20} className="text-ink-3" />
      </div>
    )
  }

  return (
    <>
      <div
        // The session never binds the arrow keys. They stay free for paging.
        tabIndex={many ? 0 : undefined}
        onKeyDown={
          many
            ? (event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault()
                  onStep(-1)
                }
                if (event.key === "ArrowRight") {
                  event.preventDefault()
                  onStep(1)
                }
              }
            : undefined
        }
        className={cn(
          "relative flex cursor-zoom-in items-center justify-center overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]",
          shape,
        )}
        style={{ height }}
        onClick={(event) => {
          // Stops the card behind from revealing the answer on this click.
          event.stopPropagation()
          setZoomed(true)
        }}
      >
        <img
          src={url}
          alt={attachment.displayName}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={broken.onError}
          className="max-h-full max-w-full object-contain"
        />

        {many && (
          <>
            <Arrow side="left" label={t("Common", "Back")} onClick={() => onStep(-1)} />
            <Arrow side="right" label={t("Common", "Next")} onClick={() => onStep(1)} />
            <span className="absolute top-2 right-2 rounded-md bg-ink/55 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-canvas opacity-0 transition-opacity group-hover/fig:opacity-100">
              {index + 1} / {total}
            </span>
          </>
        )}
      </div>

      <ImageZoomDialog attachment={attachment} url={url} open={zoomed} onOpenChange={setZoomed} />
    </>
  )
}

function ImageZoomDialog({
  attachment,
  url,
  open,
  onOpenChange,
}: {
  attachment: CardAttachmentDto
  url: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const focusReturn = useFocusReturn()

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/50" />
        <Dialog.Content
          {...focusReturn}
          aria-describedby={undefined}
          data-study-image-zoom-surface
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center p-8 outline-none"
          onClick={(event) => {
            event.stopPropagation()
            onOpenChange(false)
          }}
        >
          <Dialog.Title className="sr-only">{attachment.displayName}</Dialog.Title>
          <img
            src={url}
            alt={attachment.displayName}
            data-study-image-zoom
            draggable={false}
            className="max-h-[min(900px,75vh)] max-w-[min(1200px,75vw)] object-contain"
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Arrow({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className={cn(
        "absolute top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full",
        "bg-canvas/85 text-ink-2 shadow-canvas backdrop-blur-[2px]",
        "opacity-0 transition-opacity hover:text-ink group-hover/fig:opacity-100 focus-visible:opacity-100",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <AppIcon name={side === "left" ? "common/chevron-left" : "common/chevron-right"} size={16} strokeWidth={2} />
    </button>
  )
}
