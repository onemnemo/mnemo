import type { ReactNode } from "react"
import { Popover as RadixPopover } from "radix-ui"

import { cn } from "@/lib/utils"

export const Popover = RadixPopover.Root
export const PopoverTrigger = RadixPopover.Trigger
export const PopoverClose = RadixPopover.Close
export const PopoverAnchor = RadixPopover.Anchor

export function PopoverContent({
  children,
  align = "start",
  side = "bottom",
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  label,
}: {
  children: ReactNode
  align?: "start" | "center" | "end"
  side?: "top" | "right" | "bottom" | "left"
  className?: string
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  label?: string
}) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        aria-label={label}
        className={cn(
          // Spelled out since Tailwind reads class names from source.
          "z-[95] origin-[var(--radix-popper-transform-origin)] rounded-pop bg-surface-float p-1 text-ink shadow-pop outline-none",
          "max-h-[var(--radix-popper-available-height)] data-[state=open]:animate-menu-in data-[state=closed]:pointer-events-none data-[state=closed]:animate-[fade-in_var(--duration-instant)_ease-in_reverse_forwards]",
          className,
        )}
      >
        {children}
      </RadixPopover.Content>
    </RadixPopover.Portal>
  )
}

export function PopoverGroupLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="px-2 pb-1 pt-2 text-[11.5px] font-medium tracking-[0.01em] text-ink-3 first:pt-1">
      {children}
    </h3>
  )
}
