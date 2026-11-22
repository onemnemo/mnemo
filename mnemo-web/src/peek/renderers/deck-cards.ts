import type { CardPageDto, CardViewDto } from "@/api/types"
import { promptText } from "@/flashcards/study"

/** The mask a cloze front carries once a gap is hidden. */
const GAP = "[…]"

/** A question as alternating text and gaps, so each gap can be drawn as a chip. */
export type QuestionPart = { readonly kind: "text"; readonly value: string } | { readonly kind: "gap" }

/** Splits the question the review screen would show on its masked gaps. */
export function questionParts(card: CardViewDto["card"]): QuestionPart[] {
  const pieces = promptText(card).split(GAP)
  const parts: QuestionPart[] = []
  pieces.forEach((value, index) => {
    if (index > 0) parts.push({ kind: "gap" })
    if (value !== "") parts.push({ kind: "text", value })
  })
  return parts
}

/** Where the next page starts, or undefined once every card is loaded. */
export function nextCardOffset(pages: readonly CardPageDto[]): number | undefined {
  const last = pages[pages.length - 1]
  if (!last) return undefined
  const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
  return loaded < last.totalCount && last.items.length > 0 ? loaded : undefined
}
