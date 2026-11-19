import { describe, expect, it } from "vitest"

import { GAP, ROW_HEIGHT } from "../layout/metrics"
import type { WidgetManifest } from "../widgets/manifest"
import { previewExtent, previewSizeOf, previewZoom } from "./preview-metrics"

const manifest = (sizes: WidgetManifest["supportedSizes"], defaultSize = sizes[0]): WidgetManifest => ({
  widgetId: "t",
  ns: "T",
  author: "Mnemo",
  category: "study",
  icon: "flame",
  supportedSizes: sizes,
  defaultSize,
})

describe("preview metrics", () => {
  it("previews the smallest size that is at most two columns wide", () => {
    expect(previewSizeOf(manifest([{ columns: 4, rows: 1 }, { columns: 2, rows: 1 }]))).toEqual({ columns: 2, rows: 1 })
    expect(previewSizeOf(manifest([{ columns: 2, rows: 2 }, { columns: 1, rows: 2 }]))).toEqual({ columns: 1, rows: 2 })
  })

  it("falls back to the default size when every size is wider", () => {
    expect(previewSizeOf(manifest([{ columns: 4, rows: 1 }]))).toEqual({ columns: 4, rows: 1 })
  })

  it("measures a tile on the default board", () => {
    expect(previewExtent({ columns: 1, rows: 2 }).height).toBe(2 * ROW_HEIGHT + GAP)
  })

  it("keeps every card size inside the well at its zoom", () => {
    for (const size of [{ columns: 1, rows: 1 }, { columns: 2, rows: 1 }, { columns: 1, rows: 2 }, { columns: 2, rows: 2 }]) {
      const zoom = previewZoom(size, 225, 150)
      const { width, height } = previewExtent(size)
      expect(width * zoom).toBeLessThanOrEqual(225)
      expect(height * zoom).toBeLessThanOrEqual(150)
    }
  })

  it("zooms each size by its own factor, and fits one it does not know", () => {
    expect(previewZoom({ columns: 1, rows: 1 }, 225, 150)).toBe(0.69)
    expect(previewZoom({ columns: 2, rows: 1 }, 225, 150)).toBe(0.416)
    const odd = previewZoom({ columns: 3, rows: 3 }, 225, 150)
    const { width, height } = previewExtent({ columns: 3, rows: 3 })
    expect(width * odd).toBeLessThanOrEqual(225)
    expect(height * odd).toBeLessThanOrEqual(150 + 1e-9)
  })
})
