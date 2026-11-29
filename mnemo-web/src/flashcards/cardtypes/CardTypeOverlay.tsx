import { lazy, Suspense } from "react"
import { createPortal } from "react-dom"

import { DIALOG_WIDTH_CLASS, DIALOG_XL_HEIGHT_CLASS } from "@/components/ui/dialog-size"
import { Skeleton } from "@/components/ui/skeleton"

import { useCardTypeManager } from "./store"

const CardTypeManager = lazy(() =>
  import("./CardTypeManager").then((m) => ({ default: m.CardTypeManager })),
)

export function CardTypeOverlay() {
  const open = useCardTypeManager((state) => state.open)
  const initialTypeId = useCardTypeManager((state) => state.initialTypeId)
  const close = useCardTypeManager((state) => state.close)

  if (!open) return null
  // Keyed on the type so reopening starts from stored types and drops closed edits.
  return (
    <Suspense fallback={<CardTypeManagerShell />}>
      <CardTypeManager key={initialTypeId ?? "all"} initialTypeId={initialTypeId} onClose={close} />
    </Suspense>
  )
}

// The body needs a definite height.
function CardTypeManagerShell() {
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50">
      <div className={`fixed left-1/2 top-1/2 z-50 flex ${DIALOG_WIDTH_CLASS.xl} ${DIALOG_XL_HEIGHT_CLASS} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-soft bg-canvas shadow-pop`}>
        <div className="flex items-center gap-3.5 border-b border-line-soft px-5 py-3.5">
          <Skeleton className="h-4 w-44" />
          <div className="flex-1" />
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
        <div className="flex min-h-0 flex-1 gap-4 p-5">
          <Skeleton className="h-full w-[200px] shrink-0" />
          <Skeleton className="h-full flex-1" />
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-line-soft px-5 py-3">
          <Skeleton className="h-3 w-56" />
          <div className="flex-1" />
          <Skeleton className="h-[34px] w-20" />
          <Skeleton className="h-[34px] w-[72px]" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
