import { useLayoutEffect } from "react"

import { DEFAULT_ROUTE, isRouteKey } from "@/app/route-keys"
import { clearHashIntents, navigateTo, setHashForTabs, takeHashIntent } from "@/app/router"
import { openSettings, settingsPageOfHash } from "@/settings/dialog-store"
import { getSettingValue } from "@/settings/store"

import * as model from "./model"
import type { TabsModel } from "./model"
import { canonicalRoute, isEmptyHash, itemOfRoute, migrateRoute, moduleRouteOf, routeHash, settingsLinkRoute, settledRoute } from "./route"
import { allowStoredRoute, readStoredTabs, writeStoredTabs } from "./storage"
import { tabs, useTabs } from "./store"

const SAVE_DELAY_MS = 150

/** The legacy keys the tab store replaces. Removed so a profile does not carry both. */
const LEGACY_KEYS = ["mnemo.last-route", "mnemo.notes.last-note"]

function readLegacy(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Where a profile from before the tabs left off: its last route, and its last note when that was Notes. */
function legacyRoute(): string | null {
  const last = readLegacy("mnemo.last-route")
  if (!last) return null
  const route = settledRoute(canonicalRoute(last))
  const note = route === "notes" ? readLegacy("mnemo.notes.last-note") : null
  return note ? `notes/${note}` : route
}

/** What a launch opens: saved tabs as they were, with a named page shown in its tab or a new one. */
export function launchModel(hash: string): TabsModel {
  const stored = readStoredTabs()
  const openTo = getSettingValue("App.OpenTo", "last")
  // A settings link opens the dialog over the tab that was showing, so it names no page of its own.
  const wanted = !isEmptyHash(hash) && settingsPageOfHash(hash) === undefined
    ? canonicalRoute(hash)
    : openTo !== "last"
      ? isRouteKey(openTo)
        ? openTo
        : DEFAULT_ROUTE
      : null

  if (!stored) return model.modelOf([wanted ?? (openTo === "last" ? legacyRoute() : null) ?? DEFAULT_ROUTE], 0)

  const launched = model.modelOf(stored.routes.map((route) => settledRoute(migrateRoute(route))), stored.active)
  if (wanted === null) return launched

  const showing = model.activeTab(launched)
  if (showing && model.currentRoute(showing) === wanted) return launched

  const existing = launched.tabs.find((tab) => model.currentRoute(tab) === wanted)
  return existing ? { ...launched, activeKey: existing.key } : model.open(launched, wanted)
}

function removeLegacyKeys(): void {
  try {
    for (const key of LEGACY_KEYS) localStorage.removeItem(key)
  } catch {
    // Stale keys cost a few bytes and nothing else.
  }
}

/** Moves the address to the active tab's route when it is somewhere else. */
function followActiveTab(): void {
  const route = model.activeRoute(useTabs.getState())
  if (route !== null) setHashForTabs(route)
}

/** A link to settings opens the dialog and puts the address back on the page behind it. */
function landOnSettings(page: string | null): void {
  const route = settingsLinkRoute(page)
  if (route) {
    navigateTo(routeHash(route))
    return
  }
  openSettings(page ?? undefined)
  setHashForTabs(model.activeRoute(useTabs.getState()) ?? DEFAULT_ROUTE)
}

function onHashChange(event: HashChangeEvent): void {
  const state = useTabs.getState()
  if (!state.ready) return
  const landing = settingsPageOfHash(new URL(event.newURL).hash)
  if (landing !== undefined) {
    landOnSettings(landing)
    return
  }
  // The event's own address, because two changes in one task would both read the later one.
  const route = canonicalRoute(new URL(event.newURL).hash)
  allowStoredRoute(route)
  const intent = takeHashIntent(route)
  if (intent === "own") return

  if (intent === "replace") {
    const before = model.activeRoute(state)
    tabs.replaceCurrent(route)
    // A page whose item is gone sends the tab to its module's page, so the dead route goes from every history.
    if (before && itemOfRoute(before) && route === moduleRouteOf(before)) tabs.scrub(before, route)
    return
  }
  tabs.visit(route)
}

function saveNow(): void {
  const state = useTabs.getState()
  if (!state.ready) return
  const index = state.tabs.findIndex((tab) => tab.key === state.activeKey)
  writeStoredTabs(state.tabs.map(model.currentRoute), index)
}

/** Binds the tab store to the address and to storage until the returned disposer runs. */
export function startTabs(): () => void {
  const landing = settingsPageOfHash(window.location.hash)
  if (!useTabs.getState().ready) {
    tabs.start(launchModel(window.location.hash))
    removeLegacyKeys()
  }

  followActiveTab()
  window.addEventListener("hashchange", onHashChange)
  if (landing !== undefined) landOnSettings(landing)

  let timer: number | undefined
  let shownKey = useTabs.getState().activeKey
  const unsubscribe = useTabs.subscribe((state) => {
    // Switching to a tab shows its page again, so a crash it had is given another chance.
    if (state.activeKey !== shownKey) {
      shownKey = state.activeKey
      const route = model.activeRoute(state)
      if (route !== null) allowStoredRoute(route)
    }
    followActiveTab()
    window.clearTimeout(timer)
    timer = window.setTimeout(saveNow, SAVE_DELAY_MS)
  })
  const flush = () => {
    window.clearTimeout(timer)
    saveNow()
  }
  window.addEventListener("pagehide", flush)
  saveNow()

  return () => {
    window.clearTimeout(timer)
    window.removeEventListener("hashchange", onHashChange)
    window.removeEventListener("pagehide", flush)
    unsubscribe()
    clearHashIntents()
  }
}

/** A layout effect, so the title bar never paints an empty strip. */
export function useTabsSync(): void {
  useLayoutEffect(() => startTabs(), [])
}
