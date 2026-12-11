// Kept in memory only and keyed tabKey|route.
const positions = new Map<string, number>()
const anchors = new Map<string, ScrollAnchor>()

/** A block and how far into it the top edge was. It stays right when the heights above it change. */
export interface ScrollAnchor {
  readonly sid: string
  readonly offset: number
}

export function rememberScroll(id: string, top: number, anchor: ScrollAnchor | null = null): void {
  if (top > 0) positions.set(id, top)
  else positions.delete(id)
  if (top > 0 && anchor) anchors.set(id, anchor)
  else anchors.delete(id)
}

export function recallAnchor(id: string): ScrollAnchor | null {
  return anchors.get(id) ?? null
}

export function recallScroll(id: string): number {
  return positions.get(id) ?? 0
}

export function forgetTabScroll(tabKey: string): void {
  for (const id of [...positions.keys()]) if (id.startsWith(`${tabKey}|`)) positions.delete(id)
  for (const id of [...anchors.keys()]) if (id.startsWith(`${tabKey}|`)) anchors.delete(id)
}

export function resetScrollMemory(): void {
  positions.clear()
  anchors.clear()
}
