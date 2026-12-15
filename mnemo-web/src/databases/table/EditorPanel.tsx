/** The grid renders this panel instead of the row. Right-clicks and pointer presses in it never reach the row. */

import { type ReactNode, useMemo } from "react"

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

import type { EditorClose } from "./cell-editing"
import { ROW_HEIGHT } from "./use-window"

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
  /** Cover the cell instead of opening below it. */
  cover: boolean
  /** Stay at the last position if the cell is removed from the page. */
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
