import { cn } from "@/lib/utils"
import { FOCUS, PRESS } from "@/components/ui/interaction"

/** The look of every button a page puts in the page bar. */
const BASE = cn(
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md text-ink-3 transition-colors duration-[var(--duration-fast)]",
  "hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-active data-[state=open]:text-ink",
  "disabled:pointer-events-none disabled:text-ink-4",
  PRESS,
  FOCUS,
)

export const barButton = (className?: string) => cn(BASE, "px-2 text-[13.5px]", className)
export const barIconButton = (className?: string) => cn(BASE, "w-7 justify-center", className)
