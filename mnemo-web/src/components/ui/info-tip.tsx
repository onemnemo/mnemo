import { Popover as RadixPopover } from "radix-ui"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import { FOCUS } from "./interaction"
import { MODAL_MENU_CLASS } from "./modal-menu"

/** A small (?) that opens a dark tip card with a title, an optional drawing and a sentence. */
export function InfoTip({
  label,
  title,
  art,
  children,
  className,
}: {
  label: string
  title?: string
  art?: ReactNode
  children: ReactNode
  className?: string
}) {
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
  // A tip opened inside a dialog takes the dialog menu tier, or it paints behind the dialog.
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
            // Opens and stays open, rather than the Radix toggle shutting a tip hover already opened.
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
            "inline-grid size-4 shrink-0 place-items-center rounded-full text-ink-4 opacity-70",
            "transition-[color,opacity] hover:text-ink-3 hover:opacity-100",
            "data-[state=open]:text-ink-3 data-[state=open]:opacity-100",
            FOCUS,
            className,
          )}
        >
          <AppIcon name="circle-help" size={14} strokeWidth={1.75} />
        </button>
      </RadixPopover.Trigger>
      <span id={describedBy} className="sr-only">
        {title ? `${title}. ` : null}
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
            // Z_LAYERS.menu, or the dialog menu tier inside a dialog. Spelled out for Tailwind.
            inDialog ? MODAL_MENU_CLASS : "z-[95]",
            "w-[240px] origin-[var(--radix-popper-transform-origin)] rounded-[10px] bg-tip p-3 text-tip-ink outline-none",
            "shadow-[0_0_0_1px_var(--tip-ring),var(--e-pop)]",
            "data-[state=open]:animate-menu-in data-[state=closed]:pointer-events-none",
          )}
        >
          {title ? <b className="mb-2.5 block text-[13.5px] font-semibold leading-[1.3]">{title}</b> : null}
          {art ? (
            <div aria-hidden className="mb-2.5 grid h-[88px] place-items-center overflow-hidden rounded-[8px] bg-tip-art">
              {art}
            </div>
          ) : null}
          <p className="m-0 text-[12.5px] leading-[1.45] text-tip-ink-2">{children}</p>
          <RadixPopover.Arrow width={12} height={6} className="fill-tip" />
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
