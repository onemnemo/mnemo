import { useCallback } from "react"

import { PAGE_BAR_HEIGHT } from "@/components/shell/pagebar/page-bar-height"
import { usePageBarSlots } from "@/components/shell/pagebar/page-bar-store"
import { Breadcrumbs } from "@/components/shell/topbar/Breadcrumbs"
import type { Crumb } from "@/nav/trail"

/**
 * The bar over a page: where you are, then the page's own meta and actions.
 *
 * The page fills the two slots from where it is mounted, so the bar knows nothing about notes.
 * Pages that publish nothing show the trail alone.
 */
export function PageBar({ crumbs }: { crumbs: Crumb[] }) {
  const setSlot = usePageBarSlots((state) => state.setSlot)
  const metaRef = useCallback((element: HTMLElement | null) => setSlot("meta", element), [setSlot])
  const actionsRef = useCallback((element: HTMLElement | null) => setSlot("actions", element), [setSlot])

  return (
    <div className="flex shrink-0 items-center gap-2 bg-canvas pl-3 pr-2.5" style={{ height: PAGE_BAR_HEIGHT }}>
      <Breadcrumbs crumbs={crumbs} />
      <div ref={metaRef} className="flex shrink-0 items-center gap-2" />
      <div ref={actionsRef} className="flex shrink-0 items-center gap-0.5" />
    </div>
  )
}
