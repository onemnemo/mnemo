import { Select } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import { DISABLED, FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

export interface SelectChoice {
  value: string
  label: string
  /** Shown muted after the label, in the list and on the closed control. */
  detail?: string
}

/** A custom popup because a native select would show the host OS list in a themed app. */
export function SelectControl({
  value,
  choices,
  onChange,
  disabled,
  label,
  placeholder,
  size = "compact",
  variant = "box",
  className,
}: {
  value: string
  choices: SelectChoice[]
  onChange: (next: string) => void
  disabled?: boolean
  label: string
  placeholder?: string
  size?: "compact" | "row"
  /** Ghost drops the outline so the control sits in a settings row like its text. */
  variant?: "box" | "ghost"
  className?: string
}) {
  const row = size === "row"
  const ghost = variant === "ghost"
  return (
    <Select.Root value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        aria-label={label}
        className={cn(
          "group flex h-8 items-center gap-1.5 rounded-md text-ink data-[placeholder]:text-ink-3",
          row ? "text-[14px]" : "text-[13px]",
          ghost
            ? "-mr-1.5 pl-2.5 pr-1.5 text-ink-2 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink"
            : cn(
                "justify-between gap-2.5 pl-3 pr-2",
                row ? "min-w-[96px]" : "min-w-[130px]",
                "shadow-[inset_0_0_0_1px_var(--line)] transition-shadow duration-[var(--duration-fast)] hover:shadow-[inset_0_0_0_1px_var(--ink-4)]",
                "data-[state=open]:shadow-[inset_0_0_0_1.5px_var(--accent)]",
                "focus-visible:shadow-[inset_0_0_0_1.5px_var(--accent)]",
              ),
          FOCUS,
          DISABLED,
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <Select.Value placeholder={placeholder} />
        </span>
        <Select.Icon className="text-ink-3 transition-transform duration-[var(--duration-turn)] group-data-[state=open]:rotate-180">
          <AppIcon name="chevron-down" size={14} strokeWidth={1.8} />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          align={ghost ? "end" : "start"}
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
                <Select.ItemText>
                  {choice.label}
                  {choice.detail ? <span className="ml-2 text-ink-3">{choice.detail}</span> : null}
                </Select.ItemText>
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
