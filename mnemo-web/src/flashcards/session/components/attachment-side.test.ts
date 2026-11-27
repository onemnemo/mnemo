import { describe, expect, it } from "vitest"

import type { CardAttachmentDto } from "@/api/types"

import { forSide, MAX_PER_SIDE } from "./attachment-side"

const attachment = (assetId: string, side: string) => ({ assetId, side }) as CardAttachmentDto

describe("forSide", () => {
  it("keeps the attachments of the asked side in order", () => {
    const all = [attachment("a", "front"), attachment("b", "back"), attachment("c", "front")]
    expect(forSide(all, "front").map((item) => item.assetId)).toEqual(["a", "c"])
    expect(forSide(all, "back").map((item) => item.assetId)).toEqual(["b"])
  })

  it("reads the side without regard to case and treats an unknown side as the front", () => {
    const all = [attachment("a", "Back"), attachment("b", "BACK"), attachment("c", "other")]
    expect(forSide(all, "back").map((item) => item.assetId)).toEqual(["a", "b"])
    expect(forSide(all, "front").map((item) => item.assetId)).toEqual(["c"])
  })

  it("caps a side at the editor's limit", () => {
    const all = Array.from({ length: MAX_PER_SIDE + 2 }, (_, i) => attachment(String(i), "front"))
    expect(forSide(all, "front")).toHaveLength(MAX_PER_SIDE)
  })
})
