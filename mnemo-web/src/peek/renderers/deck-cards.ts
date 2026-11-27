import type { CardPageDto } from "@/api/types"

/** Where the next page starts, or undefined once every card is loaded. */
export function nextCardOffset(pages: readonly CardPageDto[]): number | undefined {
  const last = pages[pages.length - 1]
  if (!last) return undefined
  const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
  return loaded < last.totalCount && last.items.length > 0 ? loaded : undefined
}
