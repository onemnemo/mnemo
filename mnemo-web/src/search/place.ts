import { itemOfRoute } from "@/app/tabs/route"
import type { LibraryItem } from "@/library/types"

/** The folder of the page, deck or map a route opens, or null at the root and on any other route. */
export function folderOfRoute(route: string | null, items: readonly LibraryItem[]): string | null {
  const item = route ? itemOfRoute(route) : null
  if (!item) return null
  const kind = item.kind
  return items.find((entry) => entry.kind === kind && entry.id === item.id)?.folderId ?? null
}
