import { isTransientRoute, moduleRouteOf, settledRoute } from "./route"

export interface StoredTabs {
  routes: string[]
  active: number
}

// localStorage rather than a setting because it is written on every tab change.
const TABS_KEY = "mnemo.tabs"

// A crashed route is saved as its module's page so the crash is not restored.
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
    return null
  }
}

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
    // A full or blocked store costs the next launch its tabs only.
  }
}

export function forgetStoredRoute(route: string): void {
  if (isTransientRoute(route)) return
  crashed.add(route)
  const stored = readStoredTabs()
  if (stored) writeStoredTabs(stored.routes, stored.active)
}

export function allowStoredRoute(route: string): void {
  crashed.delete(route)
}

export function clearStoredTabs(): void {
  blocked = true
  try {
    localStorage.removeItem(TABS_KEY)
  } catch {
    // A store that refuses has nothing to clear.
  }
}

export function resetStorageState(): void {
  crashed.clear()
  blocked = false
}
