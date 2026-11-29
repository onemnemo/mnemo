import { useSyncExternalStore } from "react"

import { clearStoredTabs } from "@/app/tabs/storage"
import { openSettings, settingsPageOfHash } from "@/settings/dialog-store"
import { canonicalRoute, isEmptyHash, settingsLinkRoute } from "@/app/tabs/route"

function subscribe(onStoreChange: () => void): () => void {
  window.addEventListener("hashchange", onStoreChange)
  return () => window.removeEventListener("hashchange", onStoreChange)
}

function getHash(): string {
  return window.location.hash
}

export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, getHash, getHash)
}

export interface NavigateOptions {
  replace?: boolean
}

type HashIntent = "own" | "replace"

// Each reason is taken by the first change to its route.
const intents = new Map<string, HashIntent[]>()

function markIntent(route: string, intent: HashIntent): void {
  intents.set(route, [...(intents.get(route) ?? []), intent])
}

export function takeHashIntent(route: string): HashIntent | null {
  const queue = intents.get(route)
  const intent = queue?.shift() ?? null
  if (queue?.length === 0) intents.delete(route)
  return intent
}

export function clearHashIntents(): void {
  intents.clear()
}

const toHash = (hash: string): string => (hash.startsWith("#") ? hash : `#${hash}`)

function setHash(hash: string, intent: HashIntent | null): void {
  const target = toHash(hash)
  // The same address fires nothing so an intent marked for it would never be taken.
  if (target === window.location.hash) return
  if (intent) markIntent(canonicalRoute(target), intent)
  // Always a replace because the tab store is the only history.
  window.location.replace(target)
}

const MODIFIED_CLICK_MS = 50

let modifiedClickAt = Number.NEGATIVE_INFINITY
let openInBackground: ((route: string) => void) | null = null

export function installBackgroundTabOpening(open: (route: string) => void): () => void {
  openInBackground = open
  // Stamped at each stage because a menu item acts on release and a button on click.
  const stamp = (event: MouseEvent) => {
    modifiedClickAt = event.ctrlKey || event.metaKey ? performance.now() : Number.NEGATIVE_INFINITY
  }
  const stages = ["pointerdown", "pointerup", "click"] as const
  for (const stage of stages) window.addEventListener(stage, stamp, true)
  return () => {
    for (const stage of stages) window.removeEventListener(stage, stamp, true)
    openInBackground = null
  }
}

export function navigateTo(hash: string, options: NavigateOptions = {}): void {
  if (!options.replace && openInBackground && performance.now() - modifiedClickAt < MODIFIED_CLICK_MS) {
    modifiedClickAt = Number.NEGATIVE_INFINITY
    const target = toHash(hash)
    const settingsPage = settingsPageOfHash(target)
    // Settings is a dialog and has no tab to open in.
    if (settingsPage === undefined) openInBackground(canonicalRoute(target))
    else {
      const page = settingsLinkRoute(settingsPage)
      if (page) openInBackground(page)
      else openSettings(settingsPage ?? undefined)
    }
    return
  }
  setHash(hash, options.replace ? "replace" : null)
}

export function setHashForTabs(route: string): void {
  // canonicalRoute reads a settings link as Home. It is told apart here and always moved.
  const current = window.location.hash
  if (!isEmptyHash(current) && settingsPageOfHash(current) === undefined && canonicalRoute(current) === route) return
  setHash(`#/${route}`, "own")
}

export function navigate(key: string, ...rest: Array<string | NavigateOptions>): void {
  const last = rest[rest.length - 1]
  const options = typeof last === "object" ? last : {}
  const params = rest.filter((part): part is string => typeof part === "string")
  navigateTo(["#", key, ...params].join("/"), options)
}

// The caller reloads after this, so cleanup can finish first.
export function resetToOverview(): void {
  clearStoredTabs()
  window.location.replace("#/overview")
}
