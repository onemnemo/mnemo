/**
 * The strip of canvas an overlay leaves is all or nothing, and the panel never becomes a
 * sliver.
 */

import { describe, expect, it } from "vitest"

import { overlayWidth } from "./overlay-geometry"
import { PEEK_CANVAS_STRIP, PEEK_MIN_WIDTH } from "./store"

describe("overlayWidth", () => {
  it("keeps the stored width until the row is measured", () => {
    expect(overlayWidth(0, 600)).toBe(600)
  })

  it("leaves a strip of canvas showing when there is room for one", () => {
    expect(overlayWidth(1000, 600)).toBe(600)
    expect(overlayWidth(500, 600)).toBe(500 - PEEK_CANVAS_STRIP)
    expect(overlayWidth(496, 600)).toBe(PEEK_MIN_WIDTH)
  })

  it("takes the whole canvas rather than leaving a ribbon of it", () => {
    expect(overlayWidth(495, 600)).toBe(495)
    expect(overlayWidth(300, 600)).toBe(300)
  })
})
