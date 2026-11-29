const pending = new Set<string>()

export function openWithEquation(id: string): void {
  pending.add(id)
}

export function opensWithEquation(id: string): boolean {
  return pending.has(id)
}

export function forgetOpenIntent(id: string): void {
  pending.delete(id)
}
