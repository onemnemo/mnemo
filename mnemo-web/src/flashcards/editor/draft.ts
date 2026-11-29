import type { CardAssetDto, CardAttachmentDto, CardAttachmentInputDto, CardSide } from "@/api/types"

export interface DraftAttachment {
  // Stable React key because neither id is always present.
  key: string
  id: string | null
  assetId: string | null
  side: CardSide
  displayName: string
  sizeBytes: number
  caption: string | null
}

function normalizeSide(side: string): CardSide {
  return side.toLowerCase() === "back" ? "back" : "front"
}

export function draftFromStored(attachment: CardAttachmentDto): DraftAttachment {
  return {
    key: attachment.id,
    id: attachment.id,
    assetId: attachment.assetId,
    side: normalizeSide(attachment.side),
    displayName: attachment.displayName,
    sizeBytes: attachment.sizeBytes,
    caption: attachment.caption,
  }
}

let uploadKeys = 0

export function draftFromUpload(asset: CardAssetDto, side: CardSide): DraftAttachment {
  return {
    // Minted here because attaching one picture twice returns the same asset id.
    key: `upload-${++uploadKeys}`,
    // A new attachment sends no id. The server would look for one to copy and find none.
    id: null,
    assetId: asset.assetId,
    side,
    displayName: asset.displayName,
    sizeBytes: asset.sizeBytes,
    caption: null,
  }
}

export function toAttachmentInputs(attachments: DraftAttachment[]): CardAttachmentInputDto[] {
  const order: CardSide[] = ["front", "back"]
  return order.flatMap((side) =>
    attachments
      .filter((attachment) => attachment.side === side)
      .map((attachment) => ({
        id: attachment.id,
        assetId: attachment.assetId,
        side: attachment.side,
        displayName: attachment.displayName,
        caption: attachment.caption,
      })),
  )
}
