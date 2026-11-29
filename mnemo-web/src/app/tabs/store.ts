import { create } from "zustand"

import { DEFAULT_ROUTE } from "@/app/route-keys"

import * as model from "./model"
import { emptyModel, type TabCloseScope, type TabsModel } from "./model"
import { moduleRouteOf } from "./route"
import { forgetTabScroll } from "./scroll-memory"

export interface TabsState extends TabsModel {
  // Nothing is drawn or saved before the launch chooses its tabs.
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

// The sync moves the address. These verbs change only the store.
export const tabs = {
  start: (initial: TabsModel) => useTabs.setState({ ...initial, ready: true }),
  visit: (route: string) => apply((m) => model.visit(m, route)),
  replaceCurrent: (route: string) => apply((m) => model.replaceCurrent(m, route)),
  back: () => apply((m) => model.step(m, -1)),
  forward: () => apply((m) => model.step(m, 1)),
  activate: (key: string) => apply((m) => model.activate(m, key)),
  open: (route: string, options?: model.OpenOptions) => apply((m) => model.open(m, route, options)),
  openNew: () => apply((m) => model.open(m, DEFAULT_ROUTE)),
  openInBackground: (route: string) =>
    apply((m) => model.open(m, route, { activate: false, after: m.activeKey })),
  openBeside: (route: string) => apply((m) => model.open(m, route, { after: m.activeKey })),
  close: (key: string) => apply((m) => model.close(m, [key])),
  closeScope: (key: string, scope: TabCloseScope) =>
    apply((m) => model.close(m, model.tabsToClose(m.tabs.map((tab) => tab.key), key, scope))),
  reopen: () => apply((m) => model.reopen(m)),
  move: (key: string, toIndex: number) => apply((m) => model.move(m, key, toIndex)),
  forgetRoute: (route: string) => apply((m) => model.scrub(m, route, moduleRouteOf(route))),
  scrub: (dead: string, fallback: string) => apply((m) => model.scrub(m, dead, fallback)),
  prune: (isLive: (route: string) => boolean) => apply((m) => model.prune(m, isLive)),
  cycle: (delta: 1 | -1) =>
    apply((m) => {
      const index = m.tabs.findIndex((tab) => tab.key === m.activeKey)
      const target = m.tabs[(index + delta + m.tabs.length) % m.tabs.length]
      return target ? model.activate(m, target.key) : m
    }),
  jump: (position: number | "last") =>
    apply((m) => {
      const target = position === "last" ? m.tabs[m.tabs.length - 1] : m.tabs[position - 1]
      return target ? model.activate(m, target.key) : m
    }),
}
