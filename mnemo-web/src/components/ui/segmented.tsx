import { useLayoutEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

import { DISABLED, FOCUS } from "./interaction"
import { Tooltip } from "./tooltip"

/** Arrow key to step direction. */
const ARROW_STEPS: Record<string, number | undefined> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: IconName
  disabled?: boolean
  /** A second line in the tooltip, for an option whose label needs spelling out. */
  detail?: string
}

/** Two to four short exclusive choices, all visible, with a chip that slides to the chosen one. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  mono,
  className,
}: {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (next: T) => void
  /** Accessible name for the group, since the visible label usually lives in the row beside it. */
  label: string
  /** For extensions and the like, which read as filenames rather than words. */
  mono?: boolean
  className?: string
}) {
  // With nothing checked the first option is the tab stop.
  const checkedIndex = options.findIndex((option) => option.value === value)

  const rail = useRef<HTMLDivElement>(null)
  const [chip, setChip] = useState<{ left: number; width: number } | null>(null)

  // Measured before paint; re-measured when the rail or any option resizes.
  useLayoutEffect(() => {
    const el = rail.current
    if (!el) return
    const measure = () => {
      const target = el.querySelectorAll<HTMLElement>('[role="radio"]')[checkedIndex]
      setChip(target ? { left: target.offsetLeft, width: target.offsetWidth } : null)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.querySelectorAll('[role="radio"]').forEach((option) => observer.observe(option))
    return () => observer.disconnect()
  }, [checkedIndex, options.length])

  return (
    <div
      ref={rail}
      role="radiogroup"
      aria-label={label}
      className={cn("relative flex h-8 items-center rounded-[7px] bg-frame p-0.5", className)}
    >
      {chip ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0.5 bottom-0.5 rounded-[5px] bg-surface-float shadow-[0_1px_2px_oklch(0_0_0/0.1)] transition-[left,width] duration-[var(--duration-segment)] ease-[var(--ease-segment)]"
          style={{ left: chip.left, width: chip.width }}
        />
      ) : null}
      {options.map((option, index) => {
        const on = option.value === value
        const isTabStop = checkedIndex === -1 ? index === 0 : on
        return (
          <Tooltip key={option.value} label={option.detail ? option.label : ""} detail={option.detail}>
            <button
              type="button"
              role="radio"
              aria-checked={on}
              disabled={option.disabled}
              // Roving tab stop: arrows move between options.
              tabIndex={isTabStop ? 0 : -1}
              onKeyDown={(event) => {
                const step = ARROW_STEPS[event.key]
                if (!step) return
                event.preventDefault()

                // Wraps and skips disabled options.
                const count = options.length
                for (let hop = 1; hop <= count; hop++) {
                  const at = (((index + step * hop) % count) + count) % count
                  if (options[at].disabled) continue
                  onChange(options[at].value)
                  // Focus follows the selection.
                  rail.current?.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus()
                  break
                }
              }}
              onClick={() => onChange(option.value)}
              className={cn(
                "relative z-[1] flex h-7 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[5px] px-3",
                "whitespace-nowrap transition-colors duration-[var(--duration-fast)]",
                FOCUS,
                DISABLED,
                mono ? "font-mono text-[11.5px]" : "text-[13px] font-medium",
                on ? "text-ink" : "text-ink-3 hover:text-ink-2",
              )}
            >
              {option.icon ? <AppIcon name={option.icon} size={14} strokeWidth={1.8} /> : null}
              {option.label}
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}
