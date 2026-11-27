import { DEFAULT_ROUTE } from "@/app/route-keys"

import { isTransientRoute, routeKeyOf, settledRoute } from "./route"

/** One tab: its own history of routes, and where in it the tab is now. */
export interface Tab {
  readonly key: string
  readonly history: readonly string[]
  readonly at: number
}

/** A closed tab, remembered with the slot it left. */
export interface ClosedTab {
  readonly route: string
  readonly index: number
}

export interface TabsModel {
  readonly tabs: readonly Tab[]
  readonly activeKey: string
  readonly closed: readonly ClosedTab[]
}

/** Which of a tab's neighbours a close verb takes with it. */
export type TabCloseScope = "others" | "left" | "right"

const MAX_CLOSED = 10
const MAX_HISTORY = 100

let sequence = 0

export function createTab(route: string): Tab {
  sequence += 1
  return { key: `tab-${sequence}`, history: [route], at: 0 }
}

export function currentRoute(tab: Tab): string {
  return tab.history[tab.at]
}

export function activeTab(model: TabsModel): Tab | undefined {
  return model.tabs.find((tab) => tab.key === model.activeKey)
}

/** False for the one tab left on the landing page, since closing it would only open it again. */
export function canCloseTabs(model: TabsModel): boolean {
  const tab = activeTab(model)
  return model.tabs.length > 1 || (tab !== undefined && routeKeyOf(currentRoute(tab)) !== DEFAULT_ROUTE)
}

export function emptyModel(): TabsModel {
  return { tabs: [], activeKey: "", closed: [] }
}

/** A model of one tab per route, with the tab at `active` selected. */
export function modelOf(routes: readonly string[], active: number): TabsModel {
  const tabs = (routes.length > 0 ? routes : [DEFAULT_ROUTE]).map(createTab)
  return { tabs, activeKey: tabs[Math.min(Math.max(active, 0), tabs.length - 1)].key, closed: [] }
}

function replaceTab(model: TabsModel, next: Tab): TabsModel {
  return { ...model, tabs: model.tabs.map((tab) => (tab.key === next.key ? next : tab)) }
}

/** A session that is left is over, so its entry becomes the deck it ran on. */
function settle(tab: Tab): Tab {
  const route = currentRoute(tab)
  if (!isTransientRoute(route)) return tab
  const target = settledRoute(route)
  const before = tab.history.slice(0, tab.at)
  if (before[before.length - 1] === target) return { ...tab, history: before, at: before.length - 1 }
  return { ...tab, history: [...before, target], at: before.length }
}

function settleActive(model: TabsModel): TabsModel {
  const tab = activeTab(model)
  if (!tab) return model
  const settled = settle(tab)
  return settled === tab ? model : replaceTab(model, settled)
}

/** The current entry of the active tab, or null before any tab exists. */
export function activeRoute(model: TabsModel): string | null {
  const tab = activeTab(model)
  return tab ? currentRoute(tab) : null
}

/** The address moved on its own: the active tab goes to a new entry and forward entries are dropped. */
export function visit(model: TabsModel, route: string): TabsModel {
  const tab = activeTab(model)
  if (!tab || currentRoute(tab) === route) return model

  let base = tab.history.slice(0, tab.at + 1)
  // A session never stays behind the page that replaced it.
  if (isTransientRoute(currentRoute(tab))) base = base.slice(0, -1)
  let history = base[base.length - 1] === route ? base : [...base, route]
  if (history.length > MAX_HISTORY) history = history.slice(history.length - MAX_HISTORY)
  return replaceTab(model, { ...tab, history, at: history.length - 1 })
}

/** The address was replaced: the active tab's current entry changes and the rest of its history stays. */
export function replaceCurrent(model: TabsModel, route: string): TabsModel {
  const tab = activeTab(model)
  if (!tab || currentRoute(tab) === route) return model

  const history = [...tab.history]
  history[tab.at] = route
  // Replacing into the entry just behind would leave two the same in a row.
  if (tab.at > 0 && history[tab.at - 1] === route) {
    history.splice(tab.at, 1)
    return replaceTab(model, { ...tab, history, at: tab.at - 1 })
  }
  return replaceTab(model, { ...tab, history })
}

export function canStep(model: TabsModel, delta: -1 | 1): boolean {
  const tab = activeTab(model)
  if (!tab) return false
  return delta < 0 ? tab.at > 0 : tab.at < tab.history.length - 1
}

/** Back or forward inside the active tab. A session being left is dropped from the history. */
export function step(model: TabsModel, delta: -1 | 1): TabsModel {
  const tab = activeTab(model)
  if (!tab || !canStep(model, delta)) return model
  if (delta > 0) return replaceTab(model, { ...tab, at: tab.at + 1 })
  if (isTransientRoute(currentRoute(tab))) {
    return replaceTab(model, { ...tab, history: tab.history.slice(0, tab.at), at: tab.at - 1 })
  }
  return replaceTab(model, { ...tab, at: tab.at - 1 })
}

export function activate(model: TabsModel, key: string): TabsModel {
  if (key === model.activeKey || !model.tabs.some((tab) => tab.key === key)) return model
  return { ...settleActive(model), activeKey: key }
}

/** Where a new tab goes: after the tab named, or at the end. */
export interface OpenOptions {
  activate?: boolean
  after?: string
}

export function open(model: TabsModel, route: string, options: OpenOptions = {}): TabsModel {
  const tab = createTab(route)
  const base = options.activate === false ? model : settleActive(model)
  const anchor = options.after ? base.tabs.findIndex((candidate) => candidate.key === options.after) : -1
  const index = anchor === -1 ? base.tabs.length : anchor + 1
  const tabs = [...base.tabs.slice(0, index), tab, ...base.tabs.slice(index)]
  return { ...base, tabs, activeKey: options.activate === false ? model.activeKey : tab.key }
}

/** The nearest survivor to the right, then to the left, when `closing` takes `activeKey` with it. */
export function survivingNeighbour(
  keys: readonly string[],
  closing: readonly string[],
  activeKey: string,
): string | null {
  const index = keys.indexOf(activeKey)
  if (index === -1) return null
  const gone = new Set(closing)
  for (let i = index + 1; i < keys.length; i += 1) if (!gone.has(keys[i])) return keys[i]
  for (let i = index - 1; i >= 0; i -= 1) if (!gone.has(keys[i])) return keys[i]
  return null
}

/** The keys a close verb takes down, relative to the tab it was raised on. */
export function tabsToClose(keys: readonly string[], key: string, scope: TabCloseScope): readonly string[] {
  const index = keys.indexOf(key)
  if (index === -1) return []
  if (scope === "others") return keys.filter((candidate) => candidate !== key)
  return scope === "left" ? keys.slice(0, index) : keys.slice(index + 1)
}

function without(model: TabsModel, gone: ReadonlySet<string>): TabsModel {
  const keys = model.tabs.map((tab) => tab.key)
  const tabs = model.tabs.filter((tab) => !gone.has(tab.key))
  if (tabs.length === 0) {
    const home = createTab(DEFAULT_ROUTE)
    return { ...model, tabs: [home], activeKey: home.key }
  }
  if (!gone.has(model.activeKey)) return { ...model, tabs }
  const next = survivingNeighbour(keys, [...gone], model.activeKey) ?? tabs[0].key
  return { ...model, tabs, activeKey: next }
}

/** Closes tabs in one update. The last tab never closes: Home opens in its place. */
export function close(model: TabsModel, keys: readonly string[]): TabsModel {
  const gone = new Set(keys.filter((key) => model.tabs.some((tab) => tab.key === key)))
  if (gone.size === 0) return model

  const recorded: ClosedTab[] = model.tabs.flatMap((tab, index) =>
    gone.has(tab.key) ? [{ route: settledRoute(currentRoute(tab)), index }] : [],
  )
  const closed = [...model.closed, ...recorded].slice(-MAX_CLOSED)
  return { ...without(model, gone), closed }
}

export function reopen(model: TabsModel): TabsModel {
  const last = model.closed[model.closed.length - 1]
  if (!last) return model
  const tab = createTab(last.route)
  const base = settleActive(model)
  const lone = base.tabs.length === 1 ? base.tabs[0] : undefined
  if (lone && lone.history.length === 1 && lone.history[0] === DEFAULT_ROUTE) {
    // A fresh Home tab left by closing the last tab gives way to the reopened page.
    return { ...base, tabs: [tab], activeKey: tab.key, closed: model.closed.slice(0, -1) }
  }
  const index = Math.min(last.index, base.tabs.length)
  return {
    ...base,
    tabs: [...base.tabs.slice(0, index), tab, ...base.tabs.slice(index)],
    activeKey: tab.key,
    closed: model.closed.slice(0, -1),
  }
}

export function move(model: TabsModel, key: string, toIndex: number): TabsModel {
  const from = model.tabs.findIndex((tab) => tab.key === key)
  if (from === -1 || from === toIndex) return model
  const tabs = [...model.tabs]
  const [tab] = tabs.splice(from, 1)
  tabs.splice(toIndex, 0, tab)
  return { ...model, tabs }
}

/** Every entry equal to `dead` leaves every history. A tab left with nothing falls back to `fallback`. */
export function scrub(model: TabsModel, dead: string, fallback: string): TabsModel {
  let changed = false
  const tabs = model.tabs.map((tab) => {
    if (!tab.history.includes(dead)) return tab
    changed = true

    const kept: string[] = []
    let at = -1
    tab.history.forEach((route, index) => {
      if (route !== dead && kept[kept.length - 1] !== route) kept.push(route)
      if (index === tab.at) at = kept.length - 1
    })
    if (kept.length === 0) return { ...tab, history: [fallback], at: 0 }
    return { ...tab, history: kept, at: Math.max(at, 0) }
  })
  return changed ? { ...model, tabs } : model
}

/** Drops the tabs whose current route fails `isLive`, without remembering them as closed. */
export function prune(model: TabsModel, isLive: (route: string) => boolean): TabsModel {
  const gone = new Set(model.tabs.filter((tab) => !isLive(currentRoute(tab))).map((tab) => tab.key))
  if (gone.size === 0) return model
  return without(model, gone)
}
