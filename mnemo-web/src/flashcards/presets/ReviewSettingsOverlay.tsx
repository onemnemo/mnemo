import { lazy, Suspense } from "react"
import { createPortal } from "react-dom"

import { NESTED_MODAL_CLASS } from "@/components/ui/nested-modal"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { SETTINGS_SURFACE_STYLE } from "@/settings/components/surface"

import { useReviewSettings } from "./store"

const ReviewSettings = lazy(() =>
  import("./ReviewSettings").then((m) => ({ default: m.ReviewSettings })),
)

/** Mounted once at the app shell; renders only while the store holds a target. */
export function ReviewSettingsOverlay() {
  const target = useReviewSettings((state) => state.target)
  const close = useReviewSettings((state) => state.close)

  if (!target) return null
  // Keyed on the deck so reopening from a different deck rebuilds the drafts rather than
  // leaving the previous deck's selection in place.
  return (
    <Suspense fallback={<ReviewSettingsShell />}>
      <ReviewSettings key={target.deckId ?? "no-deck"} target={target} onClose={close} />
    </Suspense>
  )
}

/**
 * The dialog's own chrome with nothing in it yet, shown while its code is still being fetched, so
 * it appears the instant it is asked for rather than leaving the trigger looking dead. Portalled
 * by hand rather than through Radix: there is no dialog primitive mounted until the real content
 * lands, only this placeholder.
 *
 * Sized like the real dialog, so the chunk landing swaps the contents and not the frame.
 */
function ReviewSettingsShell() {
  return createPortal(
    <div className={cn("fixed inset-0 bg-black/50", NESTED_MODAL_CLASS)}>
      <div
        style={SETTINGS_SURFACE_STYLE}
        className="fixed left-1/2 top-1/2 flex max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-soft bg-canvas shadow-pop"
      >
        <div className="flex items-start gap-3.5 border-b border-line-soft px-5 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
        <div className="flex min-h-0 flex-1 gap-4 p-5">
          <Skeleton className="h-full w-[210px] shrink-0" />
          <Skeleton className="h-full flex-1" />
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-line-soft px-5 py-3">
          <Skeleton className="h-3 w-32" />
          <div className="flex-1" />
          <Skeleton className="h-[34px] w-20" />
          <Skeleton className="h-[34px] w-[72px]" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
