import { Popover as RadixPopover } from "radix-ui"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import { FOCUS } from "./interaction"
import { MODAL_MENU_CLASS } from "./modal-menu"

export function InfoTip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const [inDialog, setInDialog] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const describedBy = useId()
  const timer = useRef(0)
  const pinned = useRef(false)
  const later = (value: boolean, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(value), ms)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // A tip opened in a dialog takes the dialog menu tier. Otherwise it paints behind the dialog.
  const show = (value: boolean) => {
    if (value) setInDialog(Boolean(triggerRef.current?.closest("[role=dialog]")))
    setOpen(value)
  }

  return (
    <RadixPopover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setInDialog(Boolean(triggerRef.current?.closest("[role=dialog]")))
        if (!next) pinned.current = false
        setOpen(next)
      }}
    >
      <RadixPopover.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          aria-describedby={describedBy}
          onPointerEnter={(event) => event.pointerType !== "touch" && later(true, 180)}
          onPointerLeave={(event) => event.pointerType !== "touch" && !pinned.current && later(false, 120)}
          onClick={(event) => {
            // Opens and stays open so the Radix toggle does not shut a tip hover already opened.
            event.preventDefault()
            window.clearTimeout(timer.current)
            pinned.current = true
            show(true)
          }}
          onFocus={() => show(true)}
          onBlur={() => {
            pinned.current = false
            setOpen(false)
          }}
          className={cn(
            "inline-grid size-[22px] shrink-0 place-items-center rounded-md text-ink-3",
            "transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink-2",
            "data-[state=open]:bg-frame-hover data-[state=open]:text-ink-2",
            FOCUS,
            className,
          )}
        >
          <AppIcon name="info" size={14} strokeWidth={1.75} />
        </button>
      </RadixPopover.Trigger>
      <span id={describedBy} className="sr-only">
        {children}
      </span>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="bottom"
          align="center"
          sideOffset={6}
          collisionPadding={10}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onPointerEnter={() => later(true, 0)}
          onPointerLeave={() => !pinned.current && later(false, 120)}
          className={cn(
            // Spelled out in full so Tailwind can read the class names.
            inDialog ? MODAL_MENU_CLASS : "z-[95]",
            "w-max max-w-[300px] origin-[var(--radix-popper-transform-origin)] rounded-pop bg-surface-float px-3.5 py-3 outline-none shadow-pop",
            "text-[13px] leading-[1.5] text-ink-2",
            "data-[state=open]:animate-menu-in data-[state=closed]:pointer-events-none",
          )}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
