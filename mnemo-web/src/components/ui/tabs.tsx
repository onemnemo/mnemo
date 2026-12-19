import { useEffect, useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"

import { FOCUS_INSET } from "./interaction"

export interface TabItem<T extends string> {
  value: T
  label: string
  icon?: IconName
}

/**
 * Text tabs over one panel. The underline style draws a rule along the bar's bottom edge and an
 * underline under the chosen tab. The pill style has no rule and fills the chosen tab.
 * Arrows move focus and Enter, Space or a click chooses (manual activation), so moving across
 * tabs never changes the panel under the user's hands.
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  panelId,
  variant = "underline",
  className,
}: {
  items: readonly TabItem<T>[]
  value: T
  onChange: (next: T) => void
  /** Accessible name for the tab list. */
  label: string
  /** The id of the panel the tabs switch, for `aria-controls`. */
  panelId?: string
  variant?: "underline" | "pill"
  className?: string
}) {
  const list = useRef<HTMLDivElement>(null)
  const pill = variant === "pill"
  const chosenIndex = items.findIndex((item) => item.value === value)

  // React attaches wheel listeners as passive, which cannot cancel the page scroll.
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
  }, [])

  return (
    <div className={cn("relative h-9", className)}>
      {/* The rule is its own element: the scrolling list clips to its padding box, which would cut the underline. */}
      {pill ? null : <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-line" />}
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        className="relative flex h-full items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, index) => {
          const on = item.value === value
          const isTabStop = chosenIndex === -1 ? index === 0 : on
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={panelId}
              tabIndex={isTabStop ? 0 : -1}
              onKeyDown={(event) => {
                const at = rovingIndex(event.key, index, items.length)
                if (at === null) return
                event.preventDefault()
                list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[at]?.focus()
              }}
              onClick={() => onChange(item.value)}
              className={cn(
                "relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13.5px]",
                "transition-[background-color,color] duration-[var(--duration-fast)]",
                "hover:bg-frame-hover hover:text-ink active:bg-frame-active",
                FOCUS_INSET,
                on ? "font-medium text-ink" : "text-ink-3",
                on && pill && "bg-frame-active hover:bg-frame-active",
              )}
            >
              {item.icon ? <AppIcon name={item.icon} size={14} /> : null}
              <span className="max-w-[200px] truncate">{item.label}</span>
              {on && !pill ? (
                <span
                  aria-hidden
                  data-slot="tab-underline"
                  className="pointer-events-none absolute inset-x-2 -bottom-1 h-0.5 rounded-[1px] bg-ink"
                />
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
