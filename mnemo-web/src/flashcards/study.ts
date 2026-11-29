import type { CardDto } from "@/api/types"

/** Non-greedy keeps adjacent deletions separate. */
const CLOZE = /\{\{c\d+::([\s\S]*?)\}\}/g

export const CLOZE_MASK = "[…]"

export function maskCloze(front: string): string {
  return front.replace(CLOZE, CLOZE_MASK)
}

/** Whitespace stays outside the markers. Otherwise "** Tokyo **" shows literal asterisks. */
export function revealCloze(text: string): string {
  return text.replace(CLOZE, (_match, inner: string) => {
    const spans = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)
    if (!spans || !spans[2]) return inner
    return `${spans[1]}**${spans[2]}**${spans[3]}`
  })
}

/** Catches cloze deletions that generation could not read. One can span a line break. */
export function promptText(card: CardDto): string {
  return card.type === "cloze" ? maskCloze(card.front) : card.front
}

/** A cloze back holds the filled sentence. The answer is read from there. */
export function answerText(card: CardDto): string {
  if (card.type !== "cloze") return card.back
  return card.back.trim() ? revealCloze(card.back) : revealCloze(card.front)
}

export type PromptSize = "s" | "m" | "l"

export function promptSize(text: string, hasImage: boolean): PromptSize {
  const trimmed = text.trim()
  const plain = trimmed
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, "xxxx")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
  const oneLine = !/\n/.test(trimmed)
  const size: PromptSize = plain.length <= 40 && oneLine ? "s" : plain.length <= 120 ? "m" : "l"
  return hasImage && size === "s" ? "m" : size
}
