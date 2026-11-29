import type { CardStateFilter, CardType } from "@/api/types"

export const STATE_FILTERS: readonly CardStateFilter[] = [
  "all",
  "due",
  "new",
  "learning",
  "suspended",
  "flagged",
]

export const CARD_TYPES: readonly CardType[] = ["classic", "cloze"]

// Spelled out instead of Anki's leech.
export type LapsesFilter = "any" | "once-or-more" | "three-or-more" | "never"

export const LAPSES_FILTERS: readonly LapsesFilter[] = ["once-or-more", "three-or-more", "never"]

// Never forgotten means maxLapses 0.
export function lapsesBounds(filter: LapsesFilter): { min: number | null; max: number | null } {
  switch (filter) {
    case "once-or-more":
      return { min: 1, max: null }
    case "three-or-more":
      return { min: 3, max: null }
    case "never":
      return { min: null, max: 0 }
    default:
      return { min: null, max: null }
  }
}

export const STATE_FILTER_KEY: Record<CardStateFilter, string> = {
  all: "StateFilterAll",
  due: "StateFilterDue",
  "new": "StateFilterNew",
  learning: "StateFilterLearning",
  suspended: "StateFilterSuspended",
  flagged: "StateFilterFlagged",
}

export const CARD_TYPE_KEY: Record<CardType, string> = {
  classic: "CardTypeClassic",
  cloze: "CardTypeCloze",
  occlusion: "CardTypeOcclusion",
}

export const LAPSES_FILTER_KEY: Record<LapsesFilter, string> = {
  any: "LapsesFilterAny",
  "once-or-more": "LapsesFilterOnceOrMore",
  "three-or-more": "LapsesFilterThreeOrMore",
  never: "LapsesFilterNever",
}

export const LAPSES_TOKEN_KEY: Record<LapsesFilter, string> = {
  any: "LapsesTokenAny",
  "once-or-more": "LapsesTokenOnceOrMore",
  "three-or-more": "LapsesTokenThreeOrMore",
  never: "LapsesTokenNever",
}
