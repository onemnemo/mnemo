import { EMOJI_ALIASES } from "./aliases"
import {
  CURATED_CATEGORIES,
  EMOJI_CATEGORIES,
  RECENT_CATEGORY,
  UNICODE_GROUP_CATEGORY,
  type EmojiCategoryId,
} from "./categories"
import type { EmojiEntry, EmojiIndex } from "./types"

// Loaded on demand because most sessions never open the picker.

interface RawEmoji {
  readonly name: string
  readonly group: string
}

let pending: Promise<EmojiIndex> | undefined

export function loadEmojiIndex(): Promise<EmojiIndex> {
  pending ??= Promise.all([
    import("unicode-emoji-json/data-by-emoji.json"),
    import("unicode-emoji-json/data-ordered-emoji.json"),
    import("emojilib"),
  ]).then(([byEmoji, ordered, lib]) =>
    buildEmojiIndex(
      (byEmoji.default ?? byEmoji) as unknown as Record<string, RawEmoji>,
      (ordered.default ?? ordered) as unknown as string[],
      (lib.default ?? lib) as unknown as Record<string, string[]>,
    ),
  )

  return pending
}

export function buildEmojiIndex(
  byEmoji: Record<string, RawEmoji>,
  ordered: readonly string[],
  keywordsByEmoji: Record<string, readonly string[]>,
): EmojiIndex {
  const curatedOf = invertCurated()
  const aliasesOf = invertAliases()

  const all: EmojiEntry[] = []
  const byChar = new Map<string, EmojiEntry>()

  for (const char of ordered) {
    const raw = byEmoji[char]
    // Ordered but absent from the data. It has no name to search.
    if (!raw) continue

    const categories = new Set<EmojiCategoryId>(curatedOf.get(char))
    const group = UNICODE_GROUP_CATEGORY[raw.group]
    if (group) categories.add(group)
    // Recent is filled from user picks so no entry may belong to it.
    categories.delete(RECENT_CATEGORY)

    const entry: EmojiEntry = {
      char,
      name: raw.name,
      keywords: mergeKeywords(raw.name, keywordsByEmoji[char], aliasesOf.get(char)),
      categories: [...categories],
    }

    all.push(entry)
    byChar.set(char, entry)
  }

  return { all, byCategory: groupByCategory(all), byChar }
}

function mergeKeywords(
  name: string,
  datasetKeywords: readonly string[] | undefined,
  aliases: readonly string[] | undefined,
): readonly string[] {
  const seen = new Set<string>()

  for (const term of [name, ...(datasetKeywords ?? []), ...(aliases ?? [])]) {
    const value = term.trim().toLowerCase()
    if (value) seen.add(value)
  }

  return [...seen]
}

function invertCurated(): Map<string, EmojiCategoryId[]> {
  const result = new Map<string, EmojiCategoryId[]>()

  for (const [category, chars] of Object.entries(CURATED_CATEGORIES)) {
    for (const char of chars ?? []) {
      const existing = result.get(char)
      if (existing) existing.push(category as EmojiCategoryId)
      else result.set(char, [category as EmojiCategoryId])
    }
  }

  return result
}

function invertAliases(): Map<string, string[]> {
  const result = new Map<string, string[]>()

  for (const [term, chars] of Object.entries(EMOJI_ALIASES)) {
    for (const char of chars) {
      const existing = result.get(char)
      if (existing) existing.push(term)
      else result.set(char, [term])
    }
  }

  return result
}

function groupByCategory(all: readonly EmojiEntry[]): Map<EmojiCategoryId, EmojiEntry[]> {
  const byChar = new Map(all.map((entry) => [entry.char, entry]))
  const result = new Map<EmojiCategoryId, EmojiEntry[]>()

  for (const category of EMOJI_CATEGORIES) {
    const curated = CURATED_CATEGORIES[category] ?? []
    const members: EmojiEntry[] = []
    const taken = new Set<string>()

    for (const char of curated) {
      const entry = byChar.get(char)
      if (entry && !taken.has(char)) {
        members.push(entry)
        taken.add(char)
      }
    }

    for (const entry of all) {
      if (!taken.has(entry.char) && entry.categories.includes(category)) members.push(entry)
    }

    result.set(category, members)
  }

  return result
}
