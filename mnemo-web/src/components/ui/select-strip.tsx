import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export const STRIP_HOVER = "group-hover/strip:shadow-[inset_0_0_0_1.5px_var(--ink-2)]"

export function SelectStrip({
  onToggle,
  children,
  className = "-ml-2 -mr-3 pl-2 pr-3",
}: {
  onToggle: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <span
      data-row-check
      onClick={(event) => {
        event.stopPropagation()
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
