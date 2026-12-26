import type { QueryClient } from "@tanstack/react-query"

// Modules invalidate it through invalidateLibrary after writes.
export const libraryKey = ["library"] as const
export const foldersKey = [...libraryKey, "folders"] as const
export const libraryItemsKey = [...libraryKey, "items"] as const

export function invalidateLibrary(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: libraryKey })
}
