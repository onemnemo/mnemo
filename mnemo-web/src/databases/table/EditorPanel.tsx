/** The grid renders this panel instead of the row. Right-clicks and pointer presses in it never reach the row. */

import { type ReactNode, useMemo, useState } from "react"

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

import type { EditorClose } from "./cell-editing"
import { ROW_HEIGHT } from "./use-window"

// Space kept between the panel and the window edge.
const PANEL_MARGIN = 10

interface Measurable {
  getBoundingClientRect: () => DOMRect
  contextElement?: Element
}

/** Reads the cell position on every layout pass. The panel then follows when the note scrolls. */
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

/** True if the panel fits neither below nor above the cell. */
function fitsBesideOnly(cell: DOMRect, height: number): boolean {
  const needed = height + PANEL_MARGIN
  return cell.top < needed && window.innerHeight - cell.bottom < needed
}

/** For a panel that covers the cell. True if it does not fit below and there is more room above. */
function fitsAbove(cell: DOMRect, height: number): boolean {
  const below = window.innerHeight - cell.top - PANEL_MARGIN
  return below < height && cell.bottom - PANEL_MARGIN > below
}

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
  /** Cover the cell instead of opening below it. */
  cover: boolean
  /** Stay at the last position if the cell is removed from the page. */
  keepPlace?: boolean
  /** Rough panel height, used to pick the side. */
  height?: number
  label: string
  className?: string
  children: ReactNode
}) {
  const anchor = useCellAnchor(cellDomId, keepPlace)
  // Picked once. The panel must not switch sides when its list gets shorter.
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
          // Focus moving to the grid comes from a click that `onPointerDownOutside` already handled.
          if (outside(event.detail.originalEvent.target) === "outside-grid") onClose("outside-grid")
        }}
        className={className}
      >
        {/* Stop keys here. React would bubble them to the grid and the note. */}
        <div onKeyDown={(event) => event.stopPropagation()}>{children}</div>
      </PopoverContent>
    </Popover>
  )
}
