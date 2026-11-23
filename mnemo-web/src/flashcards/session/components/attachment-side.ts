import type { CardAttachmentDto, CardSide } from "@/api/types"

/** Attachments belonging to one side, capped as the editor caps them. */
export const MAX_PER_SIDE = 3

export function forSide(attachments: CardAttachmentDto[], side: CardSide): CardAttachmentDto[] {
  // The DTO carries the side as a free string, so compare the way the editor's draft does.
  return attachments.filter((a) => (a.side.toLowerCase() === "back" ? "back" : "front") === side).slice(0, MAX_PER_SIDE)
}
