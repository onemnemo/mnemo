import type { EmojiCategoryId } from "./categories"

export interface EmojiEntry {
  // Also what gets stored.
  readonly char: string
  readonly name: string
  readonly keywords: readonly string[]
  // An emoji can sit in more than one category.
  readonly categories: readonly EmojiCategoryId[]
}

export interface EmojiIndex {
  readonly all: readonly EmojiEntry[]
  readonly byCategory: ReadonlyMap<EmojiCategoryId, readonly EmojiEntry[]>
  readonly byChar: ReadonlyMap<string, EmojiEntry>
}
