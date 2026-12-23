/**
 * The panel a cell editor draws in, anchored to the cell. It is rendered by the grid, not the row, so
 * right-click and pointer presses inside it never reach the row.
 */

import { type ReactNode, useMemo, useState } from "react"

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

import type { EditorClose } from "./cell-editing"
import { ROW_HEIGHT } from "./use-window"

// The gap to the cell and the distance a popover keeps from the window edge.
const PANEL_MARGIN = 10

interface Measurable {
  getBoundingClientRect: () => DOMRect
  contextElement?: Element
}

/** The cell's live place, read on each layout pass, so the panel follows it as the note scrolls. */
function useCellAnchor(cellDomId: string, keepPlace: boolean) {
  return useMemo(() => {
    let last = new DOMRect(-10000, -10000, 0, 0)
    const anchor: Measurable = {
      getBoundingClientRect: () => {
        const element = document.getElementById(cellDomId)
        if (!element) return keepPlace ? last : new DOMRect(-10000, -10000, 0, 0)
        last = element.getBoundingClientRect()
        return last
      },
      get contextElement() {
        return document.getElementById(cellDomId) ?? undefined
      },
    }
    return { current: anchor }
  }, [cellDomId, keepPlace])
}

/** Whether a panel fits neither under nor over the cell, so that it has to open beside it. */
function fitsBesideOnly(cell: DOMRect, height: number): boolean {
  const needed = height + PANEL_MARGIN
  return cell.top < needed && window.innerHeight - cell.bottom < needed
}

/** Whether a panel laid over the cell runs out of room below it and has more above. */
function fitsAbove(cell: DOMRect, height: number): boolean {
  const below = window.innerHeight - cell.top - PANEL_MARGIN
  return below < height && cell.bottom - PANEL_MARGIN > below
}

/** A panel anchored to the cell that closes the editor on a press or focus outside, and on Escape. */
export function EditorPanel({
  gridId,
  cellDomId,
  onClose,
  cover,
  keepPlace = false,
  height = 0,
  label,
  className,
  children,
}: {
  gridId: string
  cellDomId: string
  onClose: (how: EditorClose) => void
  /** Laid over the cell rather than below it. */
  cover: boolean
  /** Stays where the anchor last was when the anchor leaves the page. */
  keepPlace?: boolean
  /** About how tall the panel gets, for one that may not fit where it would open. */
  height?: number
  label: string
  className?: string
  children: ReactNode
}) {
  const anchor = useCellAnchor(cellDomId, keepPlace)
  // Decided once, so the panel does not change sides while its list gets shorter.
  const [side] = useState<"top" | "right" | "bottom">(() => {
    if (height === 0) return "bottom"
    const cell = anchor.current.getBoundingClientRect()
    if (cover) return fitsAbove(cell, height) ? "top" : "bottom"
    return fitsBesideOnly(cell, height) ? "right" : "bottom"
  })
  const outside = (target: EventTarget | null): EditorClose =>
    target instanceof Element && target.closest("[data-grid-id]")?.getAttribute("data-grid-id") === gridId ? "outside-cell" : "outside-grid"
  return (
    <Popover open>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        label={label}
        side={side}
        align="start"
        sideOffset={cover ? -ROW_HEIGHT : 2}
        avoidCollisions={!cover}
        attributes={{ "data-database-editor": gridId }}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          onClose("escape")
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault()
          onClose(outside(event.detail.originalEvent.target))
        }}
        onFocusOutside={(event) => {
          event.preventDefault()
          // Focus that goes to the grid came with a press the handler above already took.
          if (outside(event.detail.originalEvent.target) === "outside-grid") onClose("outside-grid")
        }}
        className={className}
      >
        {/* Keys typed here bubble through React to the grid and the note around it, which must not act on them. */}
        <div onKeyDown={(event) => event.stopPropagation()}>{children}</div>
      </PopoverContent>
    </Popover>
  )
}
