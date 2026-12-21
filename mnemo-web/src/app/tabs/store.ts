import { create } from "zustand"

import { DEFAULT_ROUTE } from "@/app/route-keys"
import { saveBeforeLeaving } from "@/lib/leaving"

import * as model from "./model"
import { emptyModel, type TabCloseScope, type TabsModel } from "./model"
import { moduleRouteOf } from "./route"
import { forgetTabScroll } from "./scroll-memory"

export interface TabsState extends TabsModel {
  // Nothing is drawn or saved before the launch chooses its tabs.
  ready: boolean
}

export const useTabs = create<TabsState>(() => ({ ...emptyModel(), ready: false }))

const shownPage = (state: TabsModel): string => {
  const tab = model.activeTab(state)
  return tab ? `${tab.key} ${model.currentRoute(tab)}` : ""
}

function show(next: (current: TabsModel) => TabsModel): void {
  const current = useTabs.getState()
  if (shownPage(next(current)) !== shownPage(current)) saveBeforeLeaving()
  apply(next)
}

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
  visit: (route: string) => show((m) => model.visit(m, route)),
  replaceCurrent: (route: string) => show((m) => model.replaceCurrent(m, route)),
  back: () => show((m) => model.step(m, -1)),
  forward: () => show((m) => model.step(m, 1)),
  activate: (key: string) => show((m) => model.activate(m, key)),
  open: (route: string, options?: model.OpenOptions) => show((m) => model.open(m, route, options)),
  openNew: () => show((m) => model.open(m, DEFAULT_ROUTE)),
  openInBackground: (route: string) =>
    apply((m) => model.open(m, route, { activate: false, after: m.activeKey })),
  openBeside: (route: string) => show((m) => model.open(m, route, { after: m.activeKey })),
  close: (key: string) => show((m) => model.close(m, [key])),
  closeScope: (key: string, scope: TabCloseScope) =>
    show((m) => model.close(m, model.tabsToClose(m.tabs.map((tab) => tab.key), key, scope))),
  reopen: () => show((m) => model.reopen(m)),
  move: (key: string, toIndex: number) => apply((m) => model.move(m, key, toIndex)),
  forgetRoute: (route: string) => apply((m) => model.scrub(m, route, moduleRouteOf(route))),
  scrub: (dead: string, fallback: string) => apply((m) => model.scrub(m, dead, fallback)),
  prune: (isLive: (route: string) => boolean) => apply((m) => model.prune(m, isLive)),
  cycle: (delta: 1 | -1) =>
    show((m) => {
      const target = model.cycleTarget(m, delta)
      return target ? model.activate(m, target.key) : m
    }),
  jump: (position: number | "last") =>
    show((m) => {
      const target = model.jumpTarget(m, position)
      return target ? model.activate(m, target.key) : m
    }),
}
