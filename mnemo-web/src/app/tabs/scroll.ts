import { useEffect, type RefObject } from "react"

import { useHashRoute } from "@/app/router"

import { activeRoute } from "./model"
import { canonicalRoute } from "./route"
import { recallAnchor, recallScroll, rememberScroll, type ScrollAnchor } from "./scroll-memory"
import { useTabs } from "./store"

const MAX_WAIT_FRAMES = 150
const READER_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const
const FOREIGN_SCROLL_PX = 100

function useScrollId(): string | null {
  const hash = useHashRoute()
  const activeKey = useTabs((state) => state.activeKey)
  const route = useTabs((state) => activeRoute(state))
  return route !== null && route === canonicalRoute(hash) ? `${activeKey}|${route}` : null
}

/** A page whose content height changes while it loads can name the place by a block instead of by pixels. */
export interface ScrollAnchors {
  capture(): ScrollAnchor | null
  /** The scrollTop that shows the anchor again. Null when it cannot be placed yet. */
  locate(anchor: ScrollAnchor): number | null
}

export function useTabScroll(ref: RefObject<HTMLElement | null>, anchors?: RefObject<ScrollAnchors | null>): void {
  const id = useScrollId()

  useEffect(() => {
    const element = ref.current
    if (!element || id === null) return

    const target = recallScroll(id)
    const anchor = recallAnchor(id)
    let restoring = target > 0
    let frame = 0
    let waited = 0

    let applied = 0

    // Read on every frame since the heights the position depends on settle while the page loads.
    const goal = () => (anchor ? (anchors?.current?.locate(anchor) ?? target) : target)
    const capture = () => anchors?.current?.capture() ?? null

    const restore = () => {
      frame = 0
      const wanted = goal()
      element.scrollTop = wanted
      applied = element.scrollTop
      waited += 1
      if (element.scrollTop >= wanted - 1 || waited >= MAX_WAIT_FRAMES) restoring = false
      else frame = requestAnimationFrame(restore)
    }

    const stopRestoring = () => {
      if (!restoring) return
      restoring = false
      cancelAnimationFrame(frame)
    }

    const onScroll = () => {
      // Loading content moves the position by a few pixels. Only a larger move counts as a scroll by someone else.
      if (restoring && Math.abs(element.scrollTop - applied) <= FOREIGN_SCROLL_PX) return
      stopRestoring()
      rememberScroll(id, element.scrollTop, capture())
    }

    element.addEventListener("scroll", onScroll, { passive: true })
    // Listens on the whole document because find and the heading index scroll the page from outside the scroller.
    const doc = element.ownerDocument
    for (const type of READER_EVENTS) doc.addEventListener(type, stopRestoring, { passive: true, capture: true })
    if (restoring) restore()
    // Another tab's page may be showing at a position that is not this one's.
    else if (element.scrollTop !== 0) element.scrollTop = 0
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener("scroll", onScroll)
      for (const type of READER_EVENTS) doc.removeEventListener(type, stopRestoring, { capture: true })
      // Saved only while the same page is showing.
      const state = useTabs.getState()
      const tabOpen = state.tabs.some((tab) => id.startsWith(`${tab.key}|`))
      const samePage = activeRoute(state) === id.slice(id.indexOf("|") + 1)
      if (!restoring && element.isConnected && tabOpen && samePage) {
        rememberScroll(id, element.scrollTop, capture())
      }
    }
  }, [ref, anchors, id])
}
