import type { ReactNode } from "react"
import { createPortal } from "react-dom"

import { usePageBarSlots, type Slot } from "./page-bar-store"

/**
 * Draws a page's own content into the page bar while the page is mounted. A portal rather than
 * a copy held in a store, so the content keeps the page's context and re-renders with it.
 */
export function PageBarSlot({ slot, children }: { slot: Slot; children: ReactNode }) {
  const target = usePageBarSlots((state) => state[slot])
  return target ? createPortal(children, target) : null
}
