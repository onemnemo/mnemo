/**
 * The panel a cell editor draws in, anchored to the cell. It is rendered by the grid, not the row, so
 * right-click and pointer presses inside it never reach the row.
 */

import { type ReactNode, useMemo } from "react"

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

import type { EditorClose } from "./cell-editing"
import { ROW_HEIGHT } from "./use-window"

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

/** A panel anchored to the cell that closes the editor on a press or focus outside, and on Escape. */
export function EditorPanel({
  gridId,
  cellDomId,
  onClose,
  cover,
  keepPlace = false,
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
  label: string
  className?: string
  children: ReactNode
}) {
  const anchor = useCellAnchor(cellDomId, keepPlace)
  const outside = (target: EventTarget | null): EditorClose =>
    target instanceof Element && target.closest("[data-grid-id]")?.getAttribute("data-grid-id") === gridId ? "outside-cell" : "outside-grid"
  return (
    <Popover open>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        label={label}
        side="bottom"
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
