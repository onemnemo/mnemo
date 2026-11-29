// Kept in memory only and keyed tabKey|route.
const positions = new Map<string, number>()

export function rememberScroll(id: string, top: number): void {
  if (top > 0) positions.set(id, top)
  else positions.delete(id)
}

export function recallScroll(id: string): number {
  return positions.get(id) ?? 0
}

export function forgetTabScroll(tabKey: string): void {
  for (const id of [...positions.keys()]) if (id.startsWith(`${tabKey}|`)) positions.delete(id)
}

export function resetScrollMemory(): void {
  positions.clear()
}
