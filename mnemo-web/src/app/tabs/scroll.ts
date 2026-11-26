import { useEffect, type RefObject } from "react"

import { useHashRoute } from "@/app/router"

import { activeRoute } from "./model"
import { canonicalRoute } from "./route"
import { recallScroll, rememberScroll } from "./scroll-memory"
import { useTabs } from "./store"

/** The longest a restore keeps waiting for the page to grow tall enough, in frames. */
const MAX_WAIT_FRAMES = 150

/** The tab and page on screen, or null while the address and the active tab disagree mid switch. */
function useScrollId(): string | null {
  const hash = useHashRoute()
  const activeKey = useTabs((state) => state.activeKey)
  const route = useTabs((state) => activeRoute(state))
  return route !== null && route === canonicalRoute(hash) ? `${activeKey}|${route}` : null
}

/** Keeps the element's scroll position per tab and page, and waits for a late page to grow before restoring. */
export function useTabScroll(ref: RefObject<HTMLElement | null>): void {
  const id = useScrollId()

  useEffect(() => {
    const element = ref.current
    if (!element || id === null) return

    const target = recallScroll(id)
    let restoring = target > 0
    let applied = -1
    let frame = 0
    let waited = 0

    const restore = () => {
      frame = 0
      element.scrollTop = target
      applied = element.scrollTop
      waited += 1
      if (applied >= target - 1 || waited >= MAX_WAIT_FRAMES) restoring = false
      else frame = requestAnimationFrame(restore)
    }

    const onScroll = () => {
      if (restoring) {
        // Our own steps arrive here too, and only a different position is the reader's.
        if (element.scrollTop === applied) return
        restoring = false
        cancelAnimationFrame(frame)
      }
      rememberScroll(id, element.scrollTop)
    }

    element.addEventListener("scroll", onScroll, { passive: true })
    if (restoring) restore()
    // Another tab's page may be showing at a position that is not this one's.
    else if (element.scrollTop !== 0) element.scrollTop = 0
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener("scroll", onScroll)
      // Saved only while the same page is showing: a different page is already in this scroller, clamped.
      const state = useTabs.getState()
      const tabOpen = state.tabs.some((tab) => id.startsWith(`${tab.key}|`))
      const samePage = activeRoute(state) === id.slice(id.indexOf("|") + 1)
      if (!restoring && element.isConnected && tabOpen && samePage) rememberScroll(id, element.scrollTop)
    }
  }, [ref, id])
}
