import { createPortal } from "react-dom"

import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { Skeleton } from "@/components/ui/skeleton"
import { lazyView } from "@/lib/lazy-view"

import { useTransfer } from "./store"

const TransferDialog = lazyView(() => import("./TransferDialog").then((m) => m.TransferDialog), TransferShell)

export function TransferOverlay() {
  const target = useTransfer((state) => state.target)
  const close = useTransfer((state) => state.close)

  if (!target) return null
  return <TransferDialog target={target} onClose={close} />
}

/** Portalled by hand. The body has a fixed height because an unsized body collapses. */
function TransferShell() {
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50">
      <div className={`fixed left-1/2 top-1/2 z-50 flex max-h-[86vh] ${DIALOG_WIDTH_CLASS.md} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog border border-line bg-[var(--overlay-background)] shadow-pop`}>
        <div className="flex items-center gap-3 border-b border-divider-subtle px-5 py-3.5">
          <Skeleton className="h-4 w-32" />
          <div className="flex-1" />
          <Skeleton className="h-8 w-[176px] rounded-md" />
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
        <div className="shrink-0 px-5 py-[18px]">
          <Skeleton className="h-[152px] w-full rounded-lg" />
        </div>
        <div className="flex shrink-0 items-center gap-3 border-t border-divider-subtle px-5 py-3.5">
          <Skeleton className="h-3 flex-1" />
          <Skeleton className="h-[34px] w-20" />
          <Skeleton className="h-[34px] w-24" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
