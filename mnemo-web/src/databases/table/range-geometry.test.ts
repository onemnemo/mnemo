import { describe, expect, it } from "vitest"

import { columnAtOffset, columnOffsets, rangeRects } from "./range-geometry"

describe("range geometry", () => {
  const offsets = columnOffsets([100, 80, 60])
  it("gives each column's left edge", () => {
    expect(offsets).toEqual([0, 100, 180, 240])
  })

  it("finds the column under an x offset and clamps at both ends", () => {
    expect(columnAtOffset(offsets, -5)).toBe(0)
    expect(columnAtOffset(offsets, 100)).toBe(1)
    expect(columnAtOffset(offsets, 239)).toBe(2)
    expect(columnAtOffset(offsets, 900)).toBe(2)
    expect(columnAtOffset([0], 5)).toBe(-1)
  })

  it("draws one rectangle over consecutive rows and splits at a group header", () => {
    // Entries: 0 header, 1 a, 2 b, 3 header, 4 c, 5 d.
    const entryIndexOf = new Map([["a", 1], ["b", 2], ["c", 4], ["d", 5]])
    const rowIds = ["a", "b", "c", "d"]
    const rects = rangeRects({ rowFrom: 1, rowTo: 3, columnFrom: 1, columnTo: 2 }, rowIds, entryIndexOf, offsets, 10)
    expect(rects).toEqual([
      { top: 20, height: 10, left: 100, width: 140 },
      { top: 40, height: 20, left: 100, width: 140 },
    ])
  })

  it("skips rows the layout has no entry for", () => {
    expect(rangeRects({ rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 0 }, ["a", "b"], new Map([["b", 3]]), offsets, 10)).toEqual([
      { top: 30, height: 10, left: 0, width: 100 },
    ])
  })
})
