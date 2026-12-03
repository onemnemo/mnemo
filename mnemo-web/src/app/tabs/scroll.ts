import { useEffect, type RefObject } from "react"

import { useHashRoute } from "@/app/router"

import { activeRoute } from "./model"
import { canonicalRoute } from "./route"
import { recallScroll, rememberScroll } from "./scroll-memory"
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

export function useTabScroll(ref: RefObject<HTMLElement | null>): void {
  const id = useScrollId()

  useEffect(() => {
    const element = ref.current
    if (!element || id === null) return

    const target = recallScroll(id)
    let restoring = target > 0
    let frame = 0
    let waited = 0

    let applied = 0

    const restore = () => {
      frame = 0
      element.scrollTop = target
      applied = element.scrollTop
      waited += 1
      if (element.scrollTop >= target - 1 || waited >= MAX_WAIT_FRAMES) restoring = false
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
      rememberScroll(id, element.scrollTop)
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
      if (!restoring && element.isConnected && tabOpen && samePage) rememberScroll(id, element.scrollTop)
    }
  }, [ref, id])
}
