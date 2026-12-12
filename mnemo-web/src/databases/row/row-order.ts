/** The rows a database view shows, in order, for stepping through them in the side peek. */

import { useMemo, useRef } from "react"
import { create } from "zustand"

import type { PeekItem } from "@/peek/store"

interface RowOrders {
  /** Row ids by the id of the view that shows them. */
  readonly orders: Readonly<Record<string, readonly string[]>>
  publish: (source: string, ids: readonly string[]) => void
  withdraw: (source: string) => void
}

export const useRowOrders = create<RowOrders>((set, get) => ({
  orders: {},
  publish: (source, ids) => {
    const current = get().orders[source]
    if (current && current.length === ids.length && current.every((id, at) => id === ids[at])) return
    set((state) => ({ orders: { ...state.orders, [source]: ids } }))
  },
  withdraw: (source) => {
    if (!(source in get().orders)) return
    set((state) => ({ orders: Object.fromEntries(Object.entries(state.orders).filter(([key]) => key !== source)) }))
  },
}))

export interface RowSteps {
  readonly previous: string | null
  readonly next: string | null
}

/**
 * The rows before and after the one in the peek, or null when it was not opened from a view that is still
 * on screen. A row that left the view keeps its place, so next is the row that moved up into it.
 */
export function useRowSteps(item: PeekItem | null): RowSteps | null {
  const row = item?.kind === "note" ? item.row : undefined
  const id = item?.id ?? ""
  const order = useRowOrders((state) => (row ? state.orders[row.source] : undefined))
  const kept = useRef<{ source: string; at: number } | null>(null)

  return useMemo(() => {
    if (!row || !order) return null
    const at = order.indexOf(id)
    if (at >= 0) {
      kept.current = { source: row.source, at }
      return { previous: order[at - 1] ?? null, next: order[at + 1] ?? null }
    }
    const place = kept.current?.source === row.source ? Math.min(kept.current.at, order.length) : 0
    return { previous: order[place - 1] ?? null, next: order[place] ?? null }
  }, [row, id, order])
}
