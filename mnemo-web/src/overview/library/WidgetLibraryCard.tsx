import { useRef, type KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { WidgetManifest } from "../widgets/manifest"
import { PREVIEW_WELL_HEIGHT, PREVIEW_WELL_WIDTH, previewSizeOf, previewZoom } from "./preview-metrics"
import { WidgetPreview } from "./WidgetPreview"

interface WidgetLibraryCardProps {
  manifest: WidgetManifest
  title: string
  /** How many of this widget are already on the board. */
  count: number
  onAdd: () => void
  /** Takes the widget off the board, the last one in board order when there are several. */
  onRemove: () => void
}

/**
 * One widget in the library: the live widget at its smallest narrow size, and its name.
 *
 * The body is a div rather than a button, because a button cannot hold the controls some widgets
 * draw. A widget on the board looks like any other card. It shows a tick, or a count when there
 * are several, and the tick turns into a minus that removes it. Pressing the body adds another,
 * except for a widget that allows only one, which has nothing to add.
 */
export function WidgetLibraryCard({ manifest, title, count, onAdd, onRemove }: WidgetLibraryCardProps) {
  const t = useT()
  const bodyRef = useRef<HTMLDivElement>(null)
  const size = previewSizeOf(manifest)
  const onBoard = count > 1 ? t("WidgetLibrary", "OnBoardCountFormat", { 0: count }) : t("WidgetLibrary", "OnBoard")
  const blocked = count > 0 && manifest.allowMultiple !== true

  function add() {
    if (!blocked) onAdd()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    add()
  }

  function remove() {
    onRemove()
    // The minus is about to go, and focus on a removed control would fall out of the dialog.
    if (count === 1) bodyRef.current?.focus()
  }

  return (
    <div className="group/card relative min-w-0">
      <div
        ref={bodyRef}
        role="button"
        tabIndex={0}
        aria-label={blocked ? `${title}, ${onBoard}` : t("WidgetLibrary", "AddNamedFormat", { 0: title })}
        aria-disabled={blocked || undefined}
        aria-description={blocked ? t("WidgetLibrary", "OnlyOnce") : count > 0 ? onBoard : undefined}
        onClick={add}
        onKeyDown={onKeyDown}
        className={cn(
          "cursor-pointer rounded-xl px-1.5 pb-2 pt-1.5 text-left transition-colors hover:bg-frame-hover",
          blocked && "cursor-default",
          PRESS,
          FOCUS,
        )}
        style={{ transitionDuration: "var(--duration-fast)" }}
      >
        <WidgetPreview
          manifest={manifest}
          size={size}
          boxWidth={0}
          boxHeight={PREVIEW_WELL_HEIGHT}
          scale={previewZoom(size, PREVIEW_WELL_WIDTH, PREVIEW_WELL_HEIGHT)}
          className="rounded-[9px] bg-frame transition-colors group-hover/card:bg-frame-active"
        />
        <div className="flex h-[30px] items-center gap-2 pl-1.5 pr-1 pt-2 text-[13.5px] font-medium text-ink">
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {count > 0 ? (
            <span
              aria-hidden
              className="grid h-5 min-w-5 shrink-0 place-items-center text-[12.5px] tabular-nums text-ink-3 group-focus-within/card:invisible group-hover/card:invisible [@media(hover:none)]:invisible"
            >
              {count > 1 ? count : <AppIcon name="check" size={14} strokeWidth={2} />}
            </span>
          ) : (
            <i
              aria-hidden
              className="hidden size-5 shrink-0 place-items-center rounded-full bg-ink text-canvas group-focus-within/card:grid group-hover/card:grid"
            >
              <AppIcon name="plus" size={14} strokeWidth={2.2} />
            </i>
          )}
        </div>
      </div>
      {count > 0 && (
        <button
          type="button"
          aria-label={t("WidgetLibrary", "RemoveFromHomeFormat", { 0: title })}
          title={t("WidgetLibrary", "RemoveFromHomeFormat", { 0: title })}
          onClick={remove}
          className={cn(
            "pointer-events-none absolute bottom-[9px] right-2.5 grid size-5 place-items-center rounded-full bg-ink text-canvas opacity-0 transition-opacity",
            "focus-visible:pointer-events-auto focus-visible:opacity-100 group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100 group-hover/card:pointer-events-auto group-hover/card:opacity-100",
            "[@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100",
            PRESS,
            FOCUS,
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
        >
          <AppIcon name="minus" size={14} strokeWidth={2.2} />
        </button>
      )}
    </div>
  )
}
