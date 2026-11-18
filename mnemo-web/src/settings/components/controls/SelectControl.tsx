import { Select } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import { DISABLED, FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

export interface SelectChoice {
  value: string
  label: string
}

/**
 * The dropdown shared by option rows, model pickers and the language switch.
 *
 * A custom popup rather than a native select: the desktop uses one too, and a native
 * control would render the host OS's own list inside a themed app.
 */
export function SelectControl({
  value,
  choices,
  onChange,
  disabled,
  label,
  placeholder,
  size = "compact",
  className,
}: {
  value: string
  choices: SelectChoice[]
  onChange: (next: string) => void
  disabled?: boolean
  /** Accessible name, since the visible label lives in the row shell. */
  label: string
  placeholder?: string
  /** `row` is the settings row size, a step larger than the compact size used beside small text. */
  size?: "compact" | "row"
  className?: string
}) {
  const row = size === "row"
  return (
    <Select.Root value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        aria-label={label}
        className={cn(
          "group flex h-8 items-center justify-between gap-2.5 rounded-lg bg-canvas pl-3 pr-2 text-ink",
          row ? "min-w-[96px] text-[14px]" : "min-w-[130px] text-[13px]",
          "shadow-[inset_0_0_0_1px_var(--line)] transition-shadow duration-[var(--duration-fast)] hover:shadow-[inset_0_0_0_1px_var(--ink-4)]",
          "data-[state=open]:shadow-[inset_0_0_0_1.5px_var(--accent)] data-[placeholder]:text-ink-3",
          "focus-visible:shadow-[inset_0_0_0_1.5px_var(--accent)]",
          FOCUS,
          DISABLED,
          className,
        )}
      >
        <Select.Value placeholder={placeholder} />
        <Select.Icon className="text-ink-3 transition-transform duration-[var(--duration-turn)] group-data-[state=open]:rotate-180">
          <AppIcon name="chevron-down" size={14} strokeWidth={1.8} />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-[150] max-h-72 min-w-[var(--radix-select-trigger-width)] animate-menu-in overflow-hidden rounded-pop bg-surface-float p-0 text-ink shadow-pop"
        >
          <Select.Viewport className="scroll-thin p-1.5">
            {choices.map((choice) => (
              <Select.Item
                key={choice.value}
                value={choice.value}
                className={cn(
                  "flex h-8 cursor-default select-none items-center gap-2.5 rounded-md px-2 text-ink outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-frame-hover",
                  row ? "text-[14px]" : "text-[13px]",
                )}
              >
                <Select.ItemText>{choice.label}</Select.ItemText>
                <Select.ItemIndicator className="ml-auto text-ink-2">
                  <AppIcon name="check" size={14} strokeWidth={2} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}
