import { lazy, Suspense, useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { Skeleton } from "@/components/ui/skeleton"

import { useCardEditor, type CardEditorTarget } from "../editor/store"

const FactEditor = lazy(() => import("./FactEditor").then((m) => ({ default: m.FactEditor })))

export function FactEditorOverlay() {
  const target = useCardEditor((state) => state.target)
  const close = useCardEditor((state) => state.close)

  if (!target) return null
  // Keyed on the target so moving to another card rebuilds the form.
  return (
    <Suspense fallback={<DelayedShell />}>
      <FactEditor key={targetKey(target)} target={target} onClose={close} />
    </Suspense>
  )
}

function targetKey(target: CardEditorTarget): string {
  return target.kind === "add" ? `add:${target.deckId}` : `edit:${target.cardId}`
}

const SHELL_DELAY_MS = 150

function DelayedShell() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHELL_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return <FactEditorShell showFrame={shown} />
}

function FactEditorShell({ showFrame }: { showFrame: boolean }) {
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50">
      {showFrame && <div className={`fixed left-1/2 top-1/2 z-50 flex h-[min(560px,86vh)] ${DIALOG_WIDTH_CLASS.lg} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-soft bg-canvas shadow-pop`}>
        <div className="flex items-center gap-1.5 py-3 pr-3 pl-5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-8 w-[130px] rounded-lg" />
          <div className="flex-1" />
          <Skeleton className="h-8 w-[110px] rounded-lg" />
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-5 pt-1 pb-3">
          <Skeleton className="h-[132px] w-full rounded-[10px]" />
          <Skeleton className="h-[104px] w-full rounded-[10px]" />
          <Skeleton className="h-6 w-40 rounded-full" />
        </div>
        <div className="flex shrink-0 items-center justify-between border-t border-line py-3 pr-3 pl-5">
          <Skeleton className="h-3 w-28" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-[34px] w-20" />
            <Skeleton className="h-[34px] w-24" />
          </div>
        </div>
      </div>}
    </div>,
    document.body,
  )
}
