import type { HTMLAttributes, ReactNode } from "react"

import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

// Stops its own pointer presses so a press on the bar does not start a marquee below.
export function FloatBar({
  children,
  className,
  ...landmark
}: { children: ReactNode; className?: string } & Pick<HTMLAttributes<HTMLDivElement>, "role" | "aria-label">) {
  return (
    <div
      {...landmark}
      className={cn(
        "pointer-events-auto flex h-10 items-center gap-0.5 rounded-[13px] bg-surface-float p-1 shadow-float animate-pop-in",
        className,
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  )
}

export interface SlotProps {
  children: ReactNode
  label: string
  chord?: string | null
  active?: boolean
  menu?: { open: boolean }
  disabled?: boolean
  onClick?: () => void
  wide?: boolean
}

export function Slot({
  children,
  label,
  chord,
  active,
  menu,
  disabled,
  onClick,
  wide,
}: SlotProps) {
  return (
    <Tooltip label={label} chord={chord}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        aria-haspopup={menu ? "menu" : undefined}
        aria-expanded={menu ? menu.open : undefined}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "grid h-8 shrink-0 place-items-center rounded-[9px] outline-none transition-colors duration-(--duration-press) ease-[ease] focus-visible:ring-2 focus-visible:ring-accent",
          wide ? "min-w-[46px] px-1.5 text-[11.5px] font-medium tabular-nums" : "w-8",
          menu && "relative",
          disabled && "pointer-events-none opacity-45",
          active ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
        )}
      >
        {children}
        {menu ? <MenuMark /> : null}
      </button>
    </Tooltip>
  )
}

// A chevron would widen the square slot.
export function MenuMark() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute right-[3px] bottom-[3px] size-[5px] opacity-70"
      style={{ backgroundColor: "currentColor", clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}
    />
  )
}

export function Sep() {
  return <span className="mx-1 h-[18px] w-px shrink-0 bg-line" aria-hidden />
}
