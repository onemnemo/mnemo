import { lazy, Suspense, useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { Skeleton } from "@/components/ui/skeleton"

import { useCardEditor, type CardEditorTarget } from "../editor/store"

const FactEditor = lazy(() => import("./FactEditor").then((m) => ({ default: m.FactEditor })))

/** Mounted once at the app shell; renders only while the editor store holds a target. */
export function FactEditorOverlay() {
  const target = useCardEditor((state) => state.target)
  const close = useCardEditor((state) => state.close)

  if (!target) return null
  // Keyed on the target so moving from one card to another rebuilds the form rather than leaving
  // the previous card's text in the boxes.
  return (
    <Suspense fallback={<DelayedShell />}>
      <FactEditor key={targetKey(target)} target={target} onClose={close} />
    </Suspense>
  )
}

function targetKey(target: CardEditorTarget): string {
  return target.kind === "add" ? `add:${target.deckId}` : `edit:${target.cardId}`
}

// A chunk that lands inside this wait never shows a placeholder at all.
const SHELL_DELAY_MS = 150

function DelayedShell() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHELL_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return shown ? <FactEditorShell /> : null
}

/**
 * The editor's own chrome with nothing in it yet, shown when its code is slow to arrive, so
 * the trigger does not look dead.
 * Portalled by hand rather than through Radix: there is no dialog primitive mounted until the real
 * content lands, only this placeholder.
 *
 * Shaped like the editor's common case, so the chunk landing swaps the contents and not the frame.
 */
function FactEditorShell() {
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50">
      <div className="fixed left-1/2 top-1/2 z-50 flex max-h-[86vh] w-[724px] max-w-[calc(100vw-3rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-soft bg-canvas shadow-pop">
        <div className="flex items-center gap-3.5 border-b border-line-soft px-5 py-3.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-[180px] rounded-lg" />
          <div className="flex-1" />
          <Skeleton className="h-8 w-[150px] rounded-lg" />
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
        <div className="flex shrink-0 flex-col gap-3.5 px-5 py-4">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-[84px] w-full rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-md" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-[62px] w-full rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-md" />
          </div>
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-3 w-80" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-12" />
            <Skeleton className="h-7 w-40 rounded-md" />
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between border-t border-line-soft px-5 py-3">
          <Skeleton className="h-3 w-40" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-[34px] w-20" />
            <Skeleton className="h-[34px] w-24" />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
