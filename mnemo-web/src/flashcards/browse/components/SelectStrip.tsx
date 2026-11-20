import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** Darkens an empty box's ring while the pointer is anywhere in its strip. */
export const STRIP_HOVER = "group-hover/strip:shadow-[inset_0_0_0_1.5px_var(--ink-2)]"

/**
 * The selection gutter: the checkbox cell stretched over the row's left padding, the gap
 * after it and the full row height. A press anywhere in it is a press on the box.
 */
export function SelectStrip({
  onToggle,
  children,
  className = "-ml-2 -mr-3 pl-2 pr-3",
}: {
  onToggle: () => void
  children: ReactNode
  /** The padding and margins that stretch the strip over its row, for a grid with other spacing. */
  className?: string
}) {
  return (
    <span
      data-row-check
      onClick={(event) => {
        event.stopPropagation()
        // The box handles its own click. The rest of the strip toggles it here.
        if ((event.target as Element).closest("button")) return
        onToggle()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn("group/strip grid cursor-pointer place-items-center self-stretch", className)}
    >
      {children}
    </span>
  )
}
