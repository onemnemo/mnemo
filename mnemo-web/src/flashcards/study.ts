import type { CardDto } from "@/api/types"

// What the review, cram and test screens all need to know about showing a card. Kept out of the
// components so the cloze rules can be read and corrected without wading through JSX, and out
// of either screen so neither owns rules the other also depends on.

/**
 * Matches one cloze deletion, e.g. `{{c1::mitochondria}}`. Non-greedy so adjacent deletions stay
 * separate, and `[\s\S]` rather than `.` because a deletion may span lines - the C# original uses
 * RegexOptions.Singleline for the same reason.
 */
const CLOZE = /\{\{c\d+::([\s\S]*?)\}\}/g

/** What a cloze deletion shows in place of its answer. */
export const CLOZE_MASK = "[…]"

/** Front of a cloze card: every deletion becomes a placeholder, whatever its ordinal. */
export function maskCloze(front: string): string {
  return front.replace(CLOZE, CLOZE_MASK)
}

/**
 * Reads whatever deletions a piece of text still carries back out, in bold.
 *
 * Whitespace the writer happened to select stays outside the markers. A marker with a space on
 * the inside is not formatting, so `** Tokyo **` would reach the card as four literal asterisks.
 */
export function revealCloze(text: string): string {
  return text.replace(CLOZE, (_match, inner: string) => {
    const spans = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)
    if (!spans || !spans[2]) return inner
    return `${spans[1]}**${spans[2]}**${spans[3]}`
  })
}

/**
 * What the card's front shows before the answer is revealed.
 *
 * Generation already masks the front it stores, so this changes nothing on most cards. It stays
 * for the ones generation could not read: a deletion written across a line break is left in the
 * row as literal markup, and masking here is what keeps it off the screen.
 */
export function promptText(card: CardDto): string {
  return card.type === "cloze" ? maskCloze(card.front) : card.front
}

/**
 * What the answer half shows.
 *
 * A cloze card's back is the sentence with its deletion filled in, written out when the card was
 * generated, so the answer is read from there. Deriving it from the front instead showed the
 * masked sentence twice and never the answer: the stored front has no markers left to reveal.
 */
export function answerText(card: CardDto): string {
  if (card.type !== "cloze") return card.back
  return card.back.trim() ? revealCloze(card.back) : revealCloze(card.front)
}

export type PromptSize = "s" | "m" | "l"

/** The type step for a prompt: short ones read as a headword, long ones as a paragraph. */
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
