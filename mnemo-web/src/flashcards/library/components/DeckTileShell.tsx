import type { ReactNode } from "react"

import { FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

import type { DeckMenuEntry } from "./deck-row-menu-items"
import { DeckRowContextMenu } from "./DeckRowContextMenu"

export const TILE_RING_ON_HOVER =
  "hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--ink)_22%,transparent)]"

/** The tile is a plain box with one button stretched over it, so Study and the menu sit beside it, not inside it. */
export function DeckTileShell({
  label,
  entries,
  onOpen,
  className,
  children,
}: {
  label: string
  entries: readonly DeckMenuEntry[]
  onOpen: (peek: boolean) => void
  className?: string
  children: ReactNode
}) {
  return (
    <DeckRowContextMenu entries={entries}>
      <div className={cn("group/deck relative transition-shadow", className)}>
        {children}
        <button
          type="button"
          aria-label={label}
          onClick={(event) => onOpen(event.altKey)}
          className={cn("absolute inset-0 cursor-pointer rounded-xl", FOCUS)}
        />
      </div>
    </DeckRowContextMenu>
  )
}
