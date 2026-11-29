import { EMOJI_CATEGORIES, RECENT_CATEGORY, type EmojiCategoryId } from "./categories"

// Matched as whole words. The list is mostly English.
const CATEGORY_HINTS: Partial<Record<EmojiCategoryId, readonly string[]>> = {
  study: ["study", "studies", "exam", "exams", "revision", "course", "school", "class", "lecture", "homework", "test"],
  science: [
    "science", "physics", "chemistry", "chemical", "biology", "astronomy", "geology", "ecology",
    "genetics", "lab", "molecule", "organic",
  ],
  medicine: [
    "medicine", "medical", "anatomy", "anatomical", "cardiology", "neurology", "pharmacology",
    "pathology", "radiology", "nursing", "clinical", "health", "surgery", "dental", "emergency", "care",
  ],
  languages: [
    "language", "languages", "vocabulary", "vocab", "grammar", "linguistics", "english", "spanish",
    "french", "german", "italian", "japanese", "chinese", "korean", "latin", "norsk", "tysk", "kanji",
  ],
  engineering: [
    "engineering", "engineer", "mechanics", "mechanical", "electronics", "electrical", "robotics",
    "architecture", "circuit", "programming", "software", "computing",
  ],
  nature: ["nature", "animal", "animals", "plant", "plants", "botany", "zoology", "food", "cooking"],
}

export function preferredCategories(context: string): readonly EmojiCategoryId[] {
  const words = new Set(context.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))
  if (words.size === 0) return []

  const scored: { category: EmojiCategoryId; hits: number }[] = []

  for (const category of EMOJI_CATEGORIES) {
    let hits = 0
    for (const hint of CATEGORY_HINTS[category] ?? []) {
      if (words.has(hint)) hits += 1
    }
    if (hits > 0) scored.push({ category, hits })
  }

  // Ties keep declared order because the sort is stable.
  scored.sort((a, b) => b.hits - a.hits)

  return scored.map((hit) => hit.category)
}

// Recent stays pinned to the front.
export function orderCategories(
  context: string,
  available: readonly EmojiCategoryId[] = EMOJI_CATEGORIES,
): readonly EmojiCategoryId[] {
  const preferred = preferredCategories(context).filter(
    (category) => category !== RECENT_CATEGORY && available.includes(category),
  )
  if (preferred.length === 0) return available

  const lead = new Set<EmojiCategoryId>(preferred)
  const rest = available.filter((category) => category !== RECENT_CATEGORY && !lead.has(category))

  return available.includes(RECENT_CATEGORY)
    ? [RECENT_CATEGORY, ...preferred, ...rest]
    : [...preferred, ...rest]
}
