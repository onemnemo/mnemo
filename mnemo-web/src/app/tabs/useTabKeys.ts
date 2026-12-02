import { useEffect } from "react"

import { warmTabData, warmTabRoute } from "@/app/prefetch"
import { installBackgroundTabOpening } from "@/app/router"
import { registerKeybindAction } from "@/keybinds/registry"
import { isModalOpen } from "@/lib/modal"

import { canCloseTabs, currentRoute, cycleTarget, jumpTarget, neighbourTabs, type Tab, type TabsModel } from "./model"
import { tabs, useTabs } from "./store"

const JUMPS = [1, 2, 3, 4, 5, 6, 7, 8] as const

const MOUSE_BACK = 3
const MOUSE_FORWARD = 4

// Lets the new page's own reads go first before its neighbours are warmed.
export const NEIGHBOUR_WARM_MS = 150

// Warms the tab a shortcut is about to show in the same key press.
function warmTarget(pick: (now: TabsModel) => Tab | undefined): void {
  const now = useTabs.getState()
  const target = pick(now)
  if (target && target.key !== now.activeKey) warmTabRoute(currentRoute(target))
}

export function useTabKeys(): void {
  useEffect(() => {
    const disposers = [
      registerKeybindAction("tabs.new", tabs.openNew),
      registerKeybindAction("tabs.close", () => {
        const now = useTabs.getState()
        if (canCloseTabs(now)) tabs.close(now.activeKey)
      }),
      registerKeybindAction("tabs.reopen", tabs.reopen),
      registerKeybindAction("tabs.next", () => {
        warmTarget((now) => cycleTarget(now, 1))
        tabs.cycle(1)
      }),
      registerKeybindAction("tabs.previous", () => {
        warmTarget((now) => cycleTarget(now, -1))
        tabs.cycle(-1)
      }),
      registerKeybindAction("tabs.back", tabs.back),
      registerKeybindAction("tabs.forward", tabs.forward),
      registerKeybindAction("tabs.jump-last", () => {
        warmTarget((now) => jumpTarget(now, "last"))
        tabs.jump("last")
      }),
      ...JUMPS.map((position) =>
        registerKeybindAction(`tabs.jump-${position}`, () => {
          warmTarget((now) => jumpTarget(now, position))
          tabs.jump(position)
        }),
      ),
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = useTabs.subscribe((state, previous) => {
      // Only a plain switch warms neighbours. Launch, opening a tab and closing one add no reads.
      if (!previous.ready || state.activeKey === previous.activeKey || state.tabs.length !== previous.tabs.length) return
      // Skip the tab just left. Its cache already holds what it showed and it may still be saving.
      const left = previous.activeKey
      clearTimeout(timer)
      timer = setTimeout(() => {
        for (const tab of neighbourTabs(useTabs.getState())) if (tab.key !== left) warmTabData(currentRoute(tab))
      }, NEIGHBOUR_WARM_MS)
    })
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => installBackgroundTabOpening(tabs.openInBackground), [])

  useEffect(() => {
    // The engine navigates on release so the press is answered and the click only refused.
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
