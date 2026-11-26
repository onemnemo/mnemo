import type { FoldedHit, Hit, Scope } from "./types"

const WORD = /\w/

/** Whether the needle appears in the title starting at a word, which is how a word-start match differs from a mid-word one. */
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

/** The hit with its lowercased text attached, so scoring a keystroke does not lowercase it again. */
export function foldHit(hit: Hit): Hit {
  return { ...hit, folded: foldedOf(hit) }
}

/**
 * How well a hit answers a query.
 *
 * The gap between a word start and a mid-word match is the part that matters:
 * "cycle" should surface "The Krebs Cycle" ahead of anything that merely contains
 * those letters somewhere. Context and hidden keywords score low on purpose, so
 * they act as a safety net rather than as competition for real title matches.
 */
export function score(hit: Hit, needle: string): number {
  const { title, context, keywords } = hit.folded ?? foldedOf(hit)
  if (title === needle) return 120
  if (title.startsWith(needle)) return 100
  if (title.includes(needle)) return startsAWord(title, needle) ? 72 : 44
  if (context.includes(needle)) return 24
  if (keywords.includes(needle)) return 16
  return 0
}

/** `#` narrows the search to tags. `>` is a mode of the palette, not a scope. */
export function scopeFor(char: string): Scope {
  return char === "#" ? "tags" : null
}
