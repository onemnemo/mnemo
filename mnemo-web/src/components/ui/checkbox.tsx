import { Checkbox as RadixCheckbox } from "radix-ui"

import { cn } from "@/lib/utils"

import { FOCUS, PRESS } from "./interaction"

/**
 * A 16px box that fills near-black when on, not accent-coloured.
 * `onToggle` takes no argument because an indeterminate box would report `true` either way.
 */
export function Checkbox({
  checked,
  onToggle,
  label,
  className,
}: {
  checked: boolean | "indeterminate"
  onToggle: () => void
  label: string
  className?: string
}) {
  return (
    <RadixCheckbox.Root
      checked={checked}
      onCheckedChange={onToggle}
      aria-label={label}
      onClick={(event) => event.stopPropagation()}
      // Keeps a double-click on the box from reaching the row.
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-[4px]",
        "transition-[background-color,box-shadow,transform] duration-[var(--duration-fast)]",
        FOCUS,
        PRESS,
        // An inset ring, so the box never changes size.
        checked === false
          ? "shadow-[inset_0_0_0_1.5px_var(--ink-3)] hover:shadow-[inset_0_0_0_1.5px_var(--ink-2)]"
          : "bg-solid text-solid-fg",
        className,
      )}
    >
      <RadixCheckbox.Indicator className="grid place-items-center">
        {checked === "indeterminate" ? (
          <span className="h-[1.5px] w-[8px] rounded-full bg-current" />
        ) : (
          <svg viewBox="0 0 10 8" className="w-[10px] fill-none stroke-current" strokeWidth={1.8} aria-hidden>
            <path d="M1 4l2.5 2.5L9 1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  )
}
