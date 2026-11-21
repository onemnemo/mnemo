// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MAX_DIMENSION, rasterize, rasterSize } from "./raster"

class UnreadableImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null

  set src(_value: string) {
    queueMicrotask(() => this.onerror?.())
  }
}

describe("rasterize", () => {
  beforeEach(() => {
    vi.stubGlobal("Image", UnreadableImage)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:map")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
  })

  afterEach(() => vi.restoreAllMocks())

  it("carries a translation key when the SVG cannot be drawn", async () => {
    await expect(rasterize({ markup: "<svg/>", width: 100, height: 100 })).rejects.toMatchObject({
      ns: "Mindmap",
      key: "ExportDrawFailed",
    })
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:map")
  })
})

describe("rasterSize", () => {
  it("multiplies by the scale", () => {
    expect(rasterSize({ width: 1080, height: 620 }, 3)).toEqual({ width: 3240, height: 1860 })
  })

  it("holds the longest side to the ceiling", () => {
    expect(rasterSize({ width: 4000, height: 1000 }, 3)).toEqual({ width: MAX_DIMENSION, height: 2000 })
  })
})
