import { cn } from "@/lib/utils"

import { DISABLED, FOCUS, PRESS } from "./interaction"

// onToggle takes no argument because an indeterminate box would report true either way.
// A plain button on purpose: a library box sets state each time one mounts, which a scrolling table pays for per row.
export function Checkbox({
  checked,
  onToggle,
  label,
  disabled,
  className,
  tabIndex,
}: {
  checked: boolean | "indeterminate"
  onToggle: () => void
  label: string
  disabled?: boolean
  className?: string
  /** -1 for a box that a surface with its own keys reaches another way. */
  tabIndex?: number
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked === "indeterminate" ? "mixed" : checked}
      data-state={checked === "indeterminate" ? "indeterminate" : checked ? "checked" : "unchecked"}
      data-disabled={disabled ? "" : undefined}
      disabled={disabled}
      tabIndex={tabIndex}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      // Enter does not tick a checkbox.
      onKeyDown={(event) => {
        if (event.key === "Enter") event.preventDefault()
      }}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-[4px]",
        "transition-[background-color,box-shadow,transform] duration-[var(--duration-fast)]",
        FOCUS,
        PRESS,
        DISABLED,
        checked === false
          ? "shadow-[inset_0_0_0_1.5px_var(--ink-3)] hover:shadow-[inset_0_0_0_1.5px_var(--ink-2)]"
          : "bg-solid text-solid-fg",
        className,
      )}
    >
      {checked === "indeterminate" ? (
        <span className="h-[1.5px] w-[8px] rounded-full bg-current" />
      ) : checked ? (
        <svg viewBox="0 0 10 8" className="w-[10px] fill-none stroke-current" strokeWidth={1.8} aria-hidden>
          <path d="M1 4l2.5 2.5L9 1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </button>
  )
}
