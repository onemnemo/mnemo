import { create } from "zustand"

import * as model from "./model"
import { emptyModel, type TabCloseScope, type TabsModel } from "./model"
import { moduleRouteOf } from "./route"
import { forgetTabScroll } from "./scroll-memory"

export interface TabsState extends TabsModel {
  /** Whether the launch has chosen its tabs. Nothing is drawn or saved before it. */
  ready: boolean
}

export const useTabs = create<TabsState>(() => ({ ...emptyModel(), ready: false }))

function apply(next: (current: TabsModel) => TabsModel): void {
  const current = useTabs.getState()
  const result = next(current)
  if (result === current) return
  useTabs.setState(result)
  const kept = new Set(result.tabs.map((tab) => tab.key))
  for (const tab of current.tabs) if (!kept.has(tab.key)) forgetTabScroll(tab.key)
}

/** The tab verbs. They change the store only, and the sync moves the address. */
export const tabs = {
  start: (initial: TabsModel) => useTabs.setState({ ...initial, ready: true }),
  visit: (route: string) => apply((m) => model.visit(m, route)),
  replaceCurrent: (route: string) => apply((m) => model.replaceCurrent(m, route)),
  back: () => apply((m) => model.step(m, -1)),
  forward: () => apply((m) => model.step(m, 1)),
  activate: (key: string) => apply((m) => model.activate(m, key)),
  open: (route: string, options?: model.OpenOptions) => apply((m) => model.open(m, route, options)),
  /** A new tab on a route, right of the active one, without leaving the page. */
  openInBackground: (route: string) =>
    apply((m) => model.open(m, route, { activate: false, after: m.activeKey })),
  /** A new tab on a route, right of the active one, and switch to it. */
  openBeside: (route: string) => apply((m) => model.open(m, route, { after: m.activeKey })),
  close: (key: string) => apply((m) => model.close(m, [key])),
  closeMany: (keys: readonly string[]) => apply((m) => model.close(m, keys)),
  closeScope: (key: string, scope: TabCloseScope) =>
    apply((m) => model.close(m, model.tabsToClose(m.tabs.map((tab) => tab.key), key, scope))),
  reopen: () => apply((m) => model.reopen(m)),
  move: (key: string, toIndex: number) => apply((m) => model.move(m, key, toIndex)),
  /** A route whose item is gone: every history drops it, and a tab left bare shows the module's page. */
  forgetRoute: (route: string) => apply((m) => model.scrub(m, route, moduleRouteOf(route))),
  scrub: (dead: string, fallback: string) => apply((m) => model.scrub(m, dead, fallback)),
  prune: (isLive: (route: string) => boolean) => apply((m) => model.prune(m, isLive)),
  /** Next or previous tab, wrapping. */
  cycle: (delta: 1 | -1) =>
    apply((m) => {
      const index = m.tabs.findIndex((tab) => tab.key === m.activeKey)
      const target = m.tabs[(index + delta + m.tabs.length) % m.tabs.length]
      return target ? model.activate(m, target.key) : m
    }),
  /** The nth tab, 1 based. Past the end is ignored, and `last` is the final tab. */
  jump: (position: number | "last") =>
    apply((m) => {
      const target = position === "last" ? m.tabs[m.tabs.length - 1] : m.tabs[position - 1]
      return target ? model.activate(m, target.key) : m
    }),
}

/** The tab state as it stands, for code that is not a component. */
export function tabsNow(): TabsState {
  return useTabs.getState()
}
