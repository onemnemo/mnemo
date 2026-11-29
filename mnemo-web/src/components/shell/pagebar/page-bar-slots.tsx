import type { ReactNode } from "react"
import { createPortal } from "react-dom"

import { usePageBarSlots, type Slot } from "./page-bar-store"

// Portalled rather than copied into the store so the content keeps the page's context.
export function PageBarSlot({ slot, children }: { slot: Slot; children: ReactNode }) {
  const target = usePageBarSlots((state) => state[slot])
  return target ? createPortal(children, target) : null
}
