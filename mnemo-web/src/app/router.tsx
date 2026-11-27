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

/** Current URL hash (e.g. "#/mindmap/abc"), kept live via `hashchange`. */
export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, getHash, getHash)
}

export interface NavigateOptions {
  /** Take the place of the current entry instead of adding one, for redirects. */
  replace?: boolean
}

type HashIntent = "own" | "replace"

/** Why the hash is about to change, by the route it changes to. Taken by the first change for that route. */
const intents = new Map<string, HashIntent[]>()

function markIntent(route: string, intent: HashIntent): void {
  intents.set(route, [...(intents.get(route) ?? []), intent])
}

/** The reason recorded for a change to `route`, if any. Taken once. */
export function takeHashIntent(route: string): HashIntent | null {
  const queue = intents.get(route)
  const intent = queue?.shift() ?? null
  if (queue?.length === 0) intents.delete(route)
  return intent
}

/** Forgets every recorded reason, for the owner of the hash going away with changes still in flight. */
export function clearHashIntents(): void {
  intents.clear()
}

const toHash = (hash: string): string => (hash.startsWith("#") ? hash : `#${hash}`)

function setHash(hash: string, intent: HashIntent | null): void {
  const target = toHash(hash)
  // The same address fires nothing, so an intent marked for it would never be taken.
  if (target === window.location.hash) return
  if (intent) markIntent(canonicalRoute(target), intent)
  // Always a replace: the tab store is the only history, so the browser keeps none.
  window.location.replace(target)
}

/** How long after a modified press a navigation still counts as its doing. */
const MODIFIED_CLICK_MS = 50

let modifiedClickAt = Number.NEGATIVE_INFINITY
let openInBackground: ((route: string) => void) | null = null

/** A Ctrl or Cmd press on anything that navigates opens the page in a new tab behind this one. */
export function installBackgroundTabOpening(open: (route: string) => void): () => void {
  openInBackground = open
  // The press is stamped at each stage, since a menu item acts on the release and a button on the click.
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

/** Navigates to a route hash, the way the address bar holds it ("#/trash"). */
export function navigateTo(hash: string, options: NavigateOptions = {}): void {
  if (!options.replace && openInBackground && performance.now() - modifiedClickAt < MODIFIED_CLICK_MS) {
    modifiedClickAt = Number.NEGATIVE_INFINITY
    const target = toHash(hash)
    const settingsPage = settingsPageOfHash(target)
    // Settings is a dialog, so a modified press has no tab to open it in.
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

/** Moves the address for the tab store, which has already changed its own state. */
export function setHashForTabs(route: string): void {
  // A settings link reads as Home to canonicalRoute, so it is told apart here and always moved.
  const current = window.location.hash
  if (!isEmptyHash(current) && settingsPageOfHash(current) === undefined && canonicalRoute(current) === route) return
  setHash(`#/${route}`, "own")
}

/**
 * Navigates to a route key, appending any path parameters ("flashcard-deck", id). A trailing
 * options object says how: `navigate("flashcards", { replace: true })`.
 */
export function navigate(key: string, ...rest: Array<string | NavigateOptions>): void {
  const last = rest[rest.length - 1]
  const options = typeof last === "object" ? last : {}
  const params = rest.filter((part): part is string => typeof part === "string")
  navigateTo(["#", key, ...params].join("/"), options)
}

/**
 * Forgets the saved tabs and replaces the current entry with the overview. The caller controls
 * reload so it can finish cleanup first.
 */
export function resetToOverview(): void {
  clearStoredTabs()
  window.location.replace("#/overview")
}
