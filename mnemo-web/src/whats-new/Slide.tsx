import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export type SlideState = "active" | "before" | "after"

/** Which side of the shown step a slide is on. */
export function slideState(index: number, step: number): SlideState {
  return index === step ? "active" : index < step ? "before" : "after"
}

/** One highlight's layer. Inactive slides fade out toward the side they are on and cannot be reached. */
export function Slide({
  state,
  axis,
  children,
  className,
}: {
  state: SlideState
  axis: "x" | "y"
  children: ReactNode
  className?: string
}) {
  const off =
    axis === "x"
      ? state === "before"
        ? "-translate-x-6"
        : "translate-x-6"
      : state === "before"
        ? "-translate-y-1"
        : "translate-y-1"
  return (
    <div
      aria-hidden={state !== "active" || undefined}
      inert={state !== "active"}
      className={cn(
        "transition-[opacity,transform] duration-[var(--duration-slow)] ease-out",
        axis === "x" && "absolute inset-0",
        state === "active" ? "opacity-100" : cn("pointer-events-none opacity-0", off),
        className,
      )}
    >
      {children}
    </div>
  )
}
