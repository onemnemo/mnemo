import { useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"

import { tabClass, useTabWheel } from "./tab-list"

export interface TabItem<T extends string> {
  value: T
  label: string
  icon?: IconName
}

/**
 * Text tabs over one panel. The underline style has a rule along the bottom and an underline under the chosen
 * tab. The pill style fills the chosen tab. Arrows only move focus. Enter, Space or a click chooses.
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

  useTabWheel(list)

  return (
    <div className={cn("relative h-9", className)}>
      {/* The rule is a separate element because the scrolling list clips to its padding box and would cut
          the underline. */}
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
              className={tabClass(on, variant)}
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
