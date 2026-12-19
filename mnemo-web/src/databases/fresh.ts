/** Inline databases made a moment ago from the editor. The first view of each puts the caret in its title, once. */

const fresh = new Set<string>()

export function markFresh(databaseId: string): void {
  fresh.add(databaseId)
}

export function isFresh(databaseId: string): boolean {
  return fresh.has(databaseId)
}

export function clearFresh(databaseId: string): void {
  fresh.delete(databaseId)
}
