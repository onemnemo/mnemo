import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const FADE = "[grid-area:1/1] transition-opacity duration-(--duration-fast) ease-out"
const HIDDEN = "pointer-events-none opacity-0"

/** Two rows stacked in one box, the second shown once `second` is true. Both stay mounted so the swap is a crossfade. */
export function Swap({
  second,
  first,
  next,
  className,
}: {
  second: boolean
  first: ReactNode
  next: ReactNode
  className: string
}) {
  return (
    <div className={cn("grid", className)}>
      <div inert={second} aria-hidden={second} className={cn(FADE, second && HIDDEN)}>
        {first}
      </div>
      <div inert={!second} aria-hidden={!second} className={cn(FADE, !second && HIDDEN)}>
        {next}
      </div>
    </div>
  )
}
