import type { QueryClient } from "@tanstack/react-query"

/**
 * The one key for the shared tree, folders and items together. Module mutations invalidate it
 * through {@link invalidateLibrary}, because a new note, a rename and a restore all change what
 * the tree shows.
 */
export const libraryKey = ["library"] as const

export function invalidateLibrary(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: libraryKey })
}
