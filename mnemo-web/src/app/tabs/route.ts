import { DEFAULT_ROUTE, isRouteKey } from "@/app/route-keys"
import { STUDY_ALL } from "@/flashcards/session/study-all"

// Canonical so two spellings of one place compare equal.
export function canonicalRoute(hash: string): string {
  const segments = hash.replace(/^#\/?/, "").split("/").filter(Boolean)
  const key = segments[0]
  if (!key || !isRouteKey(key)) return DEFAULT_ROUTE
  const params = segments.slice(1)
  return [key, ...params].join("/")
}

export function migrateRoute(route: string): string {
  if (routeKeyOf(route) !== "settings") return route
  return settingsLinkRoute(routeParamsOf(route)[0] ?? null) ?? DEFAULT_ROUTE
}

// Only the trash opens as a page of its own. Other settings links open the dialog.
export function settingsLinkRoute(page: string | null): string | null {
  return page?.toLowerCase() === "trash" ? "trash" : null
}

export function routeHash(route: string): string {
  return `#/${route}`
}

export function routeKeyOf(route: string): string {
  return route.split("/")[0] ?? DEFAULT_ROUTE
}

export function routeParamsOf(route: string): string[] {
  return route.split("/").slice(1)
}

export function isEmptyHash(hash: string): boolean {
  return hash === "" || hash === "#" || hash === "#/"
}

// Study and test sessions end when they are left.
export function isTransientRoute(route: string): boolean {
  const key = routeKeyOf(route)
  return key === "flashcard-session" || key === "flashcard-test"
}

export function settledRoute(route: string): string {
  if (!isTransientRoute(route)) return route
  const deckId = routeParamsOf(route)[0]
  return deckId && deckId !== STUDY_ALL ? `flashcard-deck/${deckId}` : "flashcards"
}

export type ItemKind = "note" | "deck" | "map"

export function itemOfRoute(route: string): { kind: ItemKind; id: string } | null {
  const [key, id] = route.split("/")
  if (!id) return null
  if (key === "notes") return { kind: "note", id }
  if (key === "flashcard-deck") return { kind: "deck", id }
  if (key === "mindmap") return { kind: "map", id }
  return null
}

export function moduleRouteOf(route: string): string {
  const key = routeKeyOf(route)
  if (key === "flashcard-deck") return "flashcards"
  return key
}
