import type { ReactNode } from "react"

import { Tooltip } from "@/components/ui/tooltip"
import type { TooltipSide } from "@/components/ui/tooltip/placement"
import { cn } from "@/lib/utils"

import { MenuMark } from "../bits"

export interface ToolbarSlotProps {
  readonly id: string
  readonly label: string
  readonly hint?: string
  readonly detail?: string
  readonly chord?: string | null
  readonly tip: TooltipSide | null
  readonly armed: boolean
  readonly menu?: { readonly open: boolean }
  readonly vertical: boolean
  readonly onPress: () => void
  readonly children: ReactNode
}

export function ToolbarSlot({ id, label, hint, detail, chord, tip, armed, menu, vertical, onPress, children }: ToolbarSlotProps) {
  return (
    <Tooltip label={tip ? (hint ?? label) : ""} chord={chord} detail={detail} side={tip ?? undefined}>
      <button
        type="button"
        data-tb-tool={id}
        aria-label={label}
        aria-keyshortcuts={chord ?? undefined}
        aria-pressed={armed}
        aria-haspopup={menu ? "true" : undefined}
        aria-expanded={menu ? menu.open : undefined}
        // A pointer press leaves focus on the canvas. The map keys keep working.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onPress}
        style={{ transition: "color var(--duration-slow) ease, background-color var(--duration-normal) ease" }}
        className={cn(
          "relative z-[1] grid size-9 shrink-0 place-items-center rounded-[10px] outline-none",
          "focus-visible:ring-2 focus-visible:ring-accent",
          vertical ? "my-px" : "mx-px",
          armed ? "text-solid-fg" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
        )}
      >
        {children}
        {menu ? <MenuMark /> : null}
      </button>
    </Tooltip>
  )
}
