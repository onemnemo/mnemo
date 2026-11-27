import type { ReactNode } from "react"

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { cn } from "@/lib/utils"

import { howOf, type OpenHow } from "../open-how"

export const ROW_TITLE = "truncate text-[14px] tracking-[-0.006em] text-ink-2"

interface ShellProps {
  id: string
  index: number
  active: boolean
  tall?: boolean
  disabled?: boolean
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
  leading: ReactNode
  trailing?: ReactNode
  /** Right-click items for the row, as the menu content. */
  menu?: ReactNode
  onMenuOpenChange?: (open: boolean) => void
  /** Called as the menu closes, to put focus back where the list is driven from. */
  onMenuClosed?: () => void
  children: ReactNode
}

export function RowShell({ id, index, active, tall, disabled, onHover, onPick, leading, trailing, menu, onMenuOpenChange, onMenuClosed, children }: ShellProps) {
  const row = (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={disabled || undefined}
      data-index={index}
      onPointerMove={() => !active && onHover(index)}
      onClick={(event) => onPick(index, howOf(event))}
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-[7px] px-2.5 transition-colors",
        tall ? "h-[52px]" : "h-9",
        active && "bg-frame-active",
        disabled && "opacity-50",
      )}
      style={{ transitionDuration: "var(--duration-instant)" }}
    >
      <span className="grid w-[17px] shrink-0 place-items-center text-ink-3">{leading}</span>
      <span className="flex min-w-0 flex-1 flex-col leading-[1.35]">{children}</span>
      {trailing ? <span className="max-w-[42%] shrink-0 truncate text-[13px] tabular-nums text-ink-3">{trailing}</span> : null}
    </div>
  )
  if (!menu) return row
  return (
    <ContextMenu onOpenChange={onMenuOpenChange}>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onMenuClosed?.()
        }}
      >
        {menu}
      </ContextMenuContent>
    </ContextMenu>
  )
}
