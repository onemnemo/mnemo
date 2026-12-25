/** Column widths, the space after the last column and how far the table goes past the text column. */

import { useContext, useLayoutEffect, useMemo, useState, type CSSProperties, type RefObject } from "react"

import { NoteOverhangContext } from "@/lib/scroller-context"

import type { Property, View } from "../model/schema"
import { columnWidthOf, reachOf, useContentEnd } from "../reach"
import { ADD_COLUMN_WIDTH } from "./column-edits"
import { columnVar, EMPTY_TITLE_WIDTH, sharedWidths, TAIL_VAR } from "./column-width"
import { columnOffsets } from "./range-geometry"
import { GUTTER_WIDTH } from "./RowGutter"

export function useColumnWidths({
  gridRef,
  scrollerOf,
  columns,
  view,
  empty,
  canAddColumn,
}: {
  gridRef: RefObject<HTMLElement | null>
  /** Must be stable. */
  scrollerOf: () => HTMLElement | null
  columns: readonly Property[]
  view: View
  /** The table has no rows and no filter hides any. */
  empty: boolean
  canAddColumn: boolean
}) {
  // Width of the note's text column. `reach` is how far a wide table may go past it.
  const [gridWidth, setGridWidth] = useState(0)
  const [reach, setReach] = useState(0)
  const addWidth = canAddColumn ? ADD_COLUMN_WIDTH : 0
  // Widths during a resize until the host saves them. Other columns do not move.
  const [liveWidths, setLiveWidths] = useState<Readonly<Record<string, number>> | null>(null)
  const widths = useMemo(() => {
    const shared = sharedWidths(columns, view, gridWidth === 0 ? null : gridWidth - addWidth, reach)
    if (empty && columns.length === 1 && view.widths?.[columns[0].id] === undefined) shared[0] = Math.min(shared[0], EMPTY_TITLE_WIDTH)
    return columns.map((property, index) => liveWidths?.[property.id] ?? shared[index])
  }, [columns, view, gridWidth, addWidth, reach, liveWidths, empty])
  const total = useMemo(() => widths.reduce((sum, width) => sum + width, 0), [widths])
  const offsets = useMemo(() => columnOffsets(widths), [widths])
  // The add column and fill count toward the table width. The row borders then reach the column edge.
  const fill = Math.max(0, gridWidth - total - addWidth)
  const wide = gridWidth > 0 && total + addWidth > gridWidth
  const tail = addWidth + fill
  useContentEnd(gridRef.current, wide ? Math.min(reach, total + tail - gridWidth) : 0)
  const widthVars = useMemo(
    () => Object.fromEntries([...widths.map((width, index) => [columnVar(index), `${String(width)}px`]), [TAIL_VAR, `${String(tail)}px`]]) as CSSProperties,
    [widths, tail],
  )
  // The row controls sit left of the table. If there is not enough room the add button is hidden.
  const [narrow, setNarrow] = useState(false)
  const overhang = useContext(NoteOverhangContext)
  useLayoutEffect(() => {
    const measure = () => {
      const grid = gridRef.current?.getBoundingClientRect()
      if (!grid || grid.width === 0) return
      setGridWidth(Math.floor(columnWidthOf(gridRef.current!)))
      setReach(reachOf(gridRef.current!))
      const edge = scrollerOf()?.getBoundingClientRect().left ?? 0
      setNarrow(grid.left - edge < GUTTER_WIDTH)
    }
    measure()
    window.addEventListener("resize", measure)
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    if (gridRef.current) observer?.observe(gridRef.current)
    return () => {
      window.removeEventListener("resize", measure)
      observer?.disconnect()
    }
  }, [gridRef, scrollerOf, overhang])

  return { gridWidth, reach, widths, offsets, total, fill, tail, wide, widthVars, narrow, setLiveWidths }
}
