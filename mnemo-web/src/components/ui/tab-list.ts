/** What the two kinds of tab list share: the look of a tab and scrolling with the wheel. */

import { useEffect, type RefObject } from "react"

import { cn } from "@/lib/utils"

import { FOCUS_INSET } from "./interaction"

/** One tab. The pill style fills the chosen one, and the underline style leaves marking it to the list. */
export const tabClass = (on: boolean, variant: "underline" | "pill", className?: string) =>
  cn(
    "relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13.5px]",
    "transition-[background-color,color] duration-[var(--duration-fast)]",
    "hover:bg-frame-hover hover:text-ink active:bg-frame-active",
    FOCUS_INSET,
    on ? "font-medium text-ink" : "text-ink-3",
    on && variant === "pill" && "bg-frame-active hover:bg-frame-active",
    className,
  )

/** Lets the wheel scroll a full list of tabs sideways. React attaches wheel listeners as passive, which cannot cancel the page scroll. */
export function useTabWheel(list: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = list.current
    if (!el) return undefined
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const before = el.scrollLeft
      el.scrollLeft += event.deltaY
      if (el.scrollLeft !== before) event.preventDefault()
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [list])
}
