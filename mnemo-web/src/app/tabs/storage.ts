import { isTransientRoute, moduleRouteOf, settledRoute } from "./route"

/** What a launch resumes: the route each tab was on, and which tab was selected. */
export interface StoredTabs {
  routes: string[]
  active: number
}

/** localStorage rather than a setting, since it is written on every tab change. */
const TABS_KEY = "mnemo.tabs"

/** Routes that crashed their page. They are saved as their module's page so a crash is not restored. */
const crashed = new Set<string>()
let blocked = false

export function readStoredTabs(): StoredTabs | null {
  try {
    const raw = localStorage.getItem(TABS_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return null
    const { tabs, active } = parsed as { tabs?: unknown; active?: unknown }
    if (!Array.isArray(tabs)) return null

    const routes = tabs.flatMap((tab) => {
      const route = (tab as { route?: unknown } | null)?.route
      return typeof route === "string" && route.length > 0 ? [route] : []
    })
    if (routes.length === 0) return null
    return { routes, active: typeof active === "number" ? active : 0 }
  } catch {
    // A store that is unreadable or holds something else means a fresh start.
    return null
  }
}

/** The routes as they would be saved: sessions as their deck, crashed pages as their module. */
function savable(routes: readonly string[], active: number): StoredTabs {
  const kept: string[] = []
  let keptActive = 0
  routes.forEach((route, index) => {
    let value = settledRoute(route)
    if (crashed.has(value)) value = moduleRouteOf(value)
    if (crashed.has(value)) return
    if (index === active) keptActive = kept.length
    kept.push(value)
  })
  return { routes: kept, active: Math.min(keptActive, Math.max(kept.length - 1, 0)) }
}

export function writeStoredTabs(routes: readonly string[], active: number): void {
  if (blocked) return
  const { routes: saved, active: savedActive } = savable(routes, active)
  try {
    if (saved.length === 0) localStorage.removeItem(TABS_KEY)
    else localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: saved.map((route) => ({ route })), active: savedActive }))
  } catch {
    // A full or blocked store costs the next launch its tabs, not this session anything.
  }
}

/** Keeps a crashed route out of what is saved, now and on every later write. */
export function forgetStoredRoute(route: string): void {
  if (isTransientRoute(route)) return
  crashed.add(route)
  const stored = readStoredTabs()
  if (stored) writeStoredTabs(stored.routes, stored.active)
}

/** Lets a route that was left out be saved again, once something opens it afresh. */
export function allowStoredRoute(route: string): void {
  crashed.delete(route)
}

/** Removes the saved tabs and stops saving, for the recovery that reloads the window. */
export function clearStoredTabs(): void {
  blocked = true
  try {
    localStorage.removeItem(TABS_KEY)
  } catch {
    // Nothing saved is the goal, and a store that refuses has nothing to clear.
  }
}

/** Lets a test start from a clean slate. */
export function resetStorageState(): void {
  crashed.clear()
  blocked = false
}
