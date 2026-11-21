import { cn } from "@/lib/utils"

/** The page bar's own buttons, one look for every control the map publishes there. */
const BASE =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md text-ink-2 transition-colors outline-none hover:bg-frame-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:text-ink-4 data-[state=open]:bg-frame-active data-[state=open]:text-ink"

export const barButton = (className?: string) => cn(BASE, "px-2 text-[13.5px] font-medium", className)
export const barIconButton = (className?: string) => cn(BASE, "w-7 justify-center", className)

/** A press must not take the keyboard from the canvas, so the tool keys keep working after it. */
export const keepCanvasFocus = { onMouseDown: (event: React.MouseEvent) => event.preventDefault() }
