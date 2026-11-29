import type { ReactNode } from "react"
import { createPortal } from "react-dom"

import { Popover, PopoverAnchor } from "@/components/ui/popover"

/** A popover opened at a point on screen, such as where a context menu was opened. */
export function PointPopover({
  at,
  onClose,
  children,
}: {
  /** The point in viewport pixels, or null while closed. */
  at: { x: number; y: number } | null
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Popover
      open={at !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {at
        ? createPortal(
            <PopoverAnchor asChild>
              <span aria-hidden style={{ position: "fixed", left: at.x, top: at.y, width: 0, height: 0 }} />
            </PopoverAnchor>,
            document.body,
          )
        : null}
      {children}
    </Popover>
  )
}
