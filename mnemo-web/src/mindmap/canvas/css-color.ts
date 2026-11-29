// A 2D canvas ignores var() and keeps its old colour. Colours are resolved to literals.
const VAR = /^var\(\s*(--[\w-]+)\s*\)$/

export interface CssColorResolver {
  resolve(color: string): string
  invalidate(): void
}

export function createCssColorResolver(root: HTMLElement = document.documentElement): CssColorResolver {
  const cache = new Map<string, string>()

  const resolve = (color: string): string => {
    const hit = cache.get(color)
    if (hit !== undefined) {
      return hit
    }

    const match = VAR.exec(color)
    // getPropertyValue can return another var() so one more pass resolves the alias.
    let value = match ? getComputedStyle(root).getPropertyValue(match[1]).trim() : color
    const nested = VAR.exec(value)
    if (nested) {
      value = getComputedStyle(root).getPropertyValue(nested[1]).trim()
    }

    const resolved = value || color
    cache.set(color, resolved)
    return resolved
  }

  // No observer because the caller already redraws on a theme change.
  return {
    resolve,
    invalidate: () => cache.clear(),
  }
}
