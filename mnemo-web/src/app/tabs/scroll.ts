import { useEffect, type RefObject } from "react"

import { useHashRoute } from "@/app/router"

import { activeRoute } from "./model"
import { canonicalRoute } from "./route"
import { recallScroll, rememberScroll } from "./scroll-memory"
import { useTabs } from "./store"

const MAX_WAIT_FRAMES = 150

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
        // Our own steps arrive here too so only a different position counts as the reader.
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
      // Saved only while the same page is showing.
      const state = useTabs.getState()
      const tabOpen = state.tabs.some((tab) => id.startsWith(`${tab.key}|`))
      const samePage = activeRoute(state) === id.slice(id.indexOf("|") + 1)
      if (!restoring && element.isConnected && tabOpen && samePage) rememberScroll(id, element.scrollTop)
    }
  }, [ref, id])
}
