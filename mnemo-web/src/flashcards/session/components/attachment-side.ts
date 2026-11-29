import type { CardAttachmentDto, CardSide } from "@/api/types"

/** The cap must match the one the editor enforces. */
export const MAX_PER_SIDE = 3

export function forSide(attachments: CardAttachmentDto[], side: CardSide): CardAttachmentDto[] {
  // The side is a free string. Compare it the way the editor does.
  return attachments.filter((a) => (a.side.toLowerCase() === "back" ? "back" : "front") === side).slice(0, MAX_PER_SIDE)
}
