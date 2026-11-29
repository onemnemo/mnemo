import type { EdgeStyle, ElementStyle } from "../model/document"

export function restyled<T extends EdgeStyle | ElementStyle>(own: T | null | undefined, patch: T): T | undefined {
  const next: Record<string, unknown> = { ...own }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete next[key]
    } else {
      next[key] = value
    }
  }
  return Object.keys(next).length > 0 ? (next as T) : undefined
}

export function clearsAnything(patch: EdgeStyle | ElementStyle): boolean {
  return Object.values(patch).some((value) => value === null)
}
