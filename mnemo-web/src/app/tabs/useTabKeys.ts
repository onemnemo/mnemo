import { useEffect } from "react"

import { DEFAULT_ROUTE } from "@/app/route-keys"
import { installBackgroundTabOpening } from "@/app/router"
import { registerKeybindAction } from "@/keybinds/registry"
import { isModalOpen } from "@/lib/modal"

import { activeTab, currentRoute } from "./model"
import { routeKeyOf } from "./route"
import { tabs, tabsNow } from "./store"

const JUMPS = [1, 2, 3, 4, 5, 6, 7, 8] as const

/** Mouse buttons 3 and 4 are the side buttons: back and forward. */
const MOUSE_BACK = 3
const MOUSE_FORWARD = 4

/** The tab shortcuts, the mouse side buttons and the modified click, while the shell is mounted. */
export function useTabKeys(): void {
  useEffect(() => {
    const disposers = [
      registerKeybindAction("tabs.new", () => tabs.open("overview")),
      registerKeybindAction("tabs.close", () => {
        const now = tabsNow()
        const active = activeTab(now)
        if (now.tabs.length > 1 || (active && routeKeyOf(currentRoute(active)) !== DEFAULT_ROUTE)) tabs.close(now.activeKey)
      }),
      registerKeybindAction("tabs.reopen", tabs.reopen),
      registerKeybindAction("tabs.next", () => tabs.cycle(1)),
      registerKeybindAction("tabs.previous", () => tabs.cycle(-1)),
      registerKeybindAction("tabs.back", tabs.back),
      registerKeybindAction("tabs.forward", tabs.forward),
      registerKeybindAction("tabs.jump-last", () => tabs.jump("last")),
      ...JUMPS.map((position) => registerKeybindAction(`tabs.jump-${position}`, () => tabs.jump(position))),
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [])

  useEffect(() => installBackgroundTabOpening(tabs.openInBackground), [])

  useEffect(() => {
    // The engine navigates on the release, so that press is answered and the click only refused.
    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== MOUSE_BACK && event.button !== MOUSE_FORWARD) return
      event.preventDefault()
      if (isModalOpen()) return
      if (event.button === MOUSE_BACK) tabs.back()
      else tabs.forward()
    }
    const onAuxClick = (event: MouseEvent) => {
      if (event.button === MOUSE_BACK || event.button === MOUSE_FORWARD) event.preventDefault()
    }
    window.addEventListener("mouseup", onMouseUp)
    window.addEventListener("auxclick", onAuxClick)
    return () => {
      window.removeEventListener("mouseup", onMouseUp)
      window.removeEventListener("auxclick", onAuxClick)
    }
  }, [])
}
