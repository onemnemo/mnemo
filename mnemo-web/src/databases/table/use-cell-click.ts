import { useCallback, type MouseEvent, type RefObject } from "react"

import { openExternally } from "@/lib/external"

import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { editKindOf } from "./cell-keys"
import type { GridPosition } from "./grid-keys"
import { linkTarget } from "./link-target"
import type { LiveGrid } from "./live-grid"

/** A click opens the cell's link or its editor. */
export function useCellClick({
  live,
  swallowClick,
  propertyOf,
  onEditStart,
}: {
  live: RefObject<LiveGrid>
  /** Set when the next click belongs to a drag. */
  swallowClick: RefObject<boolean>
  propertyOf: (columnId: string) => Property | undefined
  onEditStart: (cell: GridPosition, typed: string, at?: number | null) => void
}) {
  const follow = useCallback(
    (rowId: string, columnId: string) => {
      const property = propertyOf(columnId)
      const row = live.current.rowOf.get(rowId)
      if (!property || !row) return
      const cell = read(row, property)
      const target = cell?.kind === "text" ? linkTarget(property.type, cell.value) : null
      if (target) openExternally(target)
    },
    [live, propertyOf],
  )

  const onCellClick = useCallback(
    (cell: GridPosition, event: MouseEvent<HTMLDivElement>) => {
      const { rowId, columnId } = cell
      if (swallowClick.current) {
        swallowClick.current = false
        return
      }
      if (event.button !== 0 || event.detail > 1) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest("button")) return
      const property = propertyOf(columnId)
      if (target?.closest("[data-cell-link]")) {
        follow(rowId, columnId)
        return
      }
      if (!live.current.layout.editable) return
      if (property?.type === "title") {
        onEditStart(cell, "", caretFromPoint(event.currentTarget, event.clientX, event.clientY))
        return
      }
      const kind = editKindOf(property)
      // Select, status and date open on one click. A text cell needs a key or a double click.
      if (kind === "menu" || kind === "date") onEditStart(cell, "")
    },
    [live, swallowClick, propertyOf, follow, onEditStart],
  )

  return { follow, onCellClick }
}

/** The title text offset at a point, for placing the caret. Null if the point is not on the text. */
function caretFromPoint(cell: HTMLElement, x: number, y: number): number | null {
  const text = cell.querySelector("[data-title-text]")
  const range = document.caretRangeFromPoint?.(x, y)
  if (!text || !range || !text.contains(range.startContainer)) return null
  return range.startOffset
}
