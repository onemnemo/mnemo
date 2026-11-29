import type { FoldedHit, Hit, Scope } from "./types"

const WORD = /\w/

function startsAWord(title: string, needle: string): boolean {
  for (let at = title.indexOf(needle); at !== -1; at = title.indexOf(needle, at + 1)) {
    if (at === 0 || !WORD.test(title[at - 1])) return true
  }
  return false
}

function foldedOf(hit: Hit): FoldedHit {
  return {
    title: hit.title.toLowerCase(),
    context: (hit.context ?? "").toLowerCase(),
    keywords: (hit.keywords ?? "").toLowerCase(),
  }
}

// Lowercased once so scoring a keystroke does not lowercase it again.
export function foldHit(hit: Hit): Hit {
  return { ...hit, folded: foldedOf(hit) }
}

// Context and hidden keywords score low so they only catch what titles miss.
export function score(hit: Hit, needle: string): number {
  const { title, context, keywords } = hit.folded ?? foldedOf(hit)
  if (title === needle) return 120
  if (title.startsWith(needle)) return 100
  if (title.includes(needle)) return startsAWord(title, needle) ? 72 : 44
  if (context.includes(needle)) return 24
  if (keywords.includes(needle)) return 16
  return 0
}

// `>` is a palette mode.
export function scopeFor(char: string): Scope {
  return char === "#" ? "tags" : null
}
