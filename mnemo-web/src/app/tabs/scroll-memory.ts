/** Where each tab left each page scrolled, in memory only, keyed "tabKey|route". */
const positions = new Map<string, number>()

export function rememberScroll(id: string, top: number): void {
  if (top > 0) positions.set(id, top)
  else positions.delete(id)
}

export function recallScroll(id: string): number {
  return positions.get(id) ?? 0
}

/** Drops everything a closed tab remembered. */
export function forgetTabScroll(tabKey: string): void {
  for (const id of [...positions.keys()]) if (id.startsWith(`${tabKey}|`)) positions.delete(id)
}

/** Lets a test start with nothing remembered. */
export function resetScrollMemory(): void {
  positions.clear()
}
