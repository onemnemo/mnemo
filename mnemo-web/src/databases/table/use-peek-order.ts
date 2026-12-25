import { useEffect, useMemo } from "react"

import { usePeekStore } from "@/peek/store"

import { boardColumns } from "../board/board-layout"
import type { Property } from "../model/schema"
import { useRowOrders } from "../row/row-order"
import type { ViewResult } from "../view/engine"

/** The row in the peek, only if it was opened from this view. The peek steps through the rows in this view's order. */
export function usePeekOrder({
  panelId,
  result,
  isBoard,
  boardProperty,
  hiddenColumns,
  collapsedHere,
}: {
  panelId: string
  result: ViewResult | undefined
  isBoard: boolean
  /** The property the board is grouped by. */
  boardProperty: Property | undefined
  hiddenColumns: ReadonlySet<string>
  collapsedHere: ReadonlySet<string>
}): string | null {
  const peeked = usePeekStore((store) => (store.item?.kind === "note" && store.item.row?.source === panelId ? store.item.id : null))
  const peeking = peeked !== null
  const peekOrder = useMemo(() => {
    if (!peeking || !result) return null
    const groups = isBoard
      ? boardProperty ? boardColumns(result.groups, boardProperty, hiddenColumns).map((column) => column.group) : []
      : result.groups.filter((group) => group.key === "all" || !collapsedHere.has(group.key))
    return [...new Set(groups.flatMap((group) => group.rows.map((row) => row.noteId)))]
  }, [peeking, result, isBoard, boardProperty, hiddenColumns, collapsedHere])
  useEffect(() => {
    if (peekOrder) useRowOrders.getState().publish(panelId, peekOrder)
  }, [panelId, peekOrder])
  useEffect(() => {
    if (peeking) return () => useRowOrders.getState().withdraw(panelId)
  }, [panelId, peeking])

  return peeked
}
