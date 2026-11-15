import { cn } from "@/lib/utils"

import { DISABLED, FOCUS } from "./interaction"

/** An on/off toggle: "this behaviour is on", where a checkbox is "include this". */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "group relative inline-flex h-5 w-[34px] shrink-0 items-center rounded-full bg-ink-3",
        "transition-colors duration-[var(--duration-switch)]",
        checked && "bg-accent",
        FOCUS,
        DISABLED,
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.25)]",
          "transition-[transform,width] duration-[var(--duration-switch)] ease-[var(--ease-switch)]",
          checked
            ? "translate-x-4 group-active:w-[19px] group-active:translate-x-[13px]"
            : "translate-x-0.5 group-active:w-[19px]",
        )}
      />
    </button>
  )
}
