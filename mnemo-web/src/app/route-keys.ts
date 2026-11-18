/** Every route key the app knows, in one place so code that reads a hash needs no page code. */
export const ROUTE_KEYS = [
  "overview",
  "notes",
  "mindmap",
  "flashcards",
  "flashcard-browse",
  "flashcard-deck",
  "flashcard-session",
  "flashcard-test",
  "settings",
  "trash",
] as const

export type RouteKey = (typeof ROUTE_KEYS)[number]

export const DEFAULT_ROUTE: RouteKey = "overview"

export function isRouteKey(key: string): key is RouteKey {
  return (ROUTE_KEYS as readonly string[]).includes(key)
}
