import { describe, expect, it } from "vitest"

import { GAP, ROW_HEIGHT } from "../layout/metrics"
import { clampToFootprints, footprintsOf, sizeInPixels, snapSize, stepSize } from "./resize"

const SIZES = [
  { columns: 1, rows: 1 },
  { columns: 2, rows: 1 },
  { columns: 1, rows: 2 },
  { columns: 2, rows: 2 },
]

// A 906px board: four columns of 216 with GAP gaps, and ROW_HEIGHT rows.
const CELL = 216

describe("sizeInPixels", () => {
  it("adds the gaps a span crosses", () => {
    expect(sizeInPixels({ columns: 2, rows: 2 }, CELL, 4)).toEqual({ width: 446, height: 2 * ROW_HEIGHT + GAP })
  })

  it("clamps a span to the columns the board has", () => {
    expect(sizeInPixels({ columns: 4, rows: 1 }, 293, 2)).toEqual({ width: 600, height: ROW_HEIGHT })
  })
})

describe("snapSize", () => {
  const snap = (width: number, height: number, current = SIZES[0], sizes = SIZES, columns = 4) =>
    snapSize(sizes, current, { width, height }, CELL, columns)

  it("picks the size whose corner is nearest the pointer", () => {
    expect(snap(230, ROW_HEIGHT)).toEqual({ columns: 1, rows: 1 })
    expect(snap(440, ROW_HEIGHT)).toEqual({ columns: 2, rows: 1 })
    expect(snap(230, 2 * ROW_HEIGHT)).toEqual({ columns: 1, rows: 2 })
    expect(snap(450, 2 * ROW_HEIGHT + GAP)).toEqual({ columns: 2, rows: 2 })
  })

  it("reaches tall sizes by dragging down", () => {
    expect(snap(216, 3 * ROW_HEIGHT)).toEqual({ columns: 1, rows: 2 })
  })

  it("only offers the sizes the widget supports", () => {
    const sizes = [SIZES[0], SIZES[1]]
    expect(snap(450, 2 * ROW_HEIGHT + GAP, SIZES[0], sizes)).toEqual({ columns: 2, rows: 1 })
  })

  it("holds the current size on an exact tie", () => {
    // Halfway between 1x1 (216 wide) and 2x1 (446 wide).
    expect(snap(331, ROW_HEIGHT, SIZES[1])).toEqual({ columns: 2, rows: 1 })
    expect(snap(331, ROW_HEIGHT, SIZES[0])).toEqual({ columns: 1, rows: 1 })
  })

  it("takes the fewest columns among sizes that draw the same box on a narrow board", () => {
    const sizes = [{ columns: 4, rows: 1 }, { columns: 2, rows: 1 }]
    const box = sizeInPixels(sizes[1], CELL, 2)

    expect(snap(box.width, box.height, SIZES[3], sizes, 2)).toEqual({ columns: 2, rows: 1 })
  })

  it("keeps the current size when the widget lists none", () => {
    expect(snapSize([], SIZES[1], { width: 900, height: 900 }, CELL, 4)).toEqual(SIZES[1])
  })
})

describe("stepSize", () => {
  it("steps from smallest to largest and stops at the ends", () => {
    expect(stepSize(SIZES, SIZES[0], 1)).toEqual({ columns: 1, rows: 2 })
    expect(stepSize(SIZES, SIZES[3], 1)).toEqual(SIZES[3])
    expect(stepSize(SIZES, SIZES[0], -1)).toEqual(SIZES[0])
    expect(stepSize(SIZES, SIZES[3], -1)).toEqual({ columns: 2, rows: 1 })
  })

  it("leaves a size the widget does not list alone", () => {
    expect(stepSize(SIZES, { columns: 4, rows: 1 }, 1)).toEqual({ columns: 4, rows: 1 })
  })
})

describe("footprintsOf", () => {
  it("has one box per allowed size, in declared order", () => {
    expect(footprintsOf(SIZES, CELL, 4).map((f) => [f.width, f.height])).toEqual([
      [216, ROW_HEIGHT],
      [446, ROW_HEIGHT],
      [216, 2 * ROW_HEIGHT + GAP],
      [446, 2 * ROW_HEIGHT + GAP],
    ])
  })

  it("merges sizes that draw the same box on a narrow board", () => {
    const wide = [{ columns: 2, rows: 1 }, { columns: 4, rows: 1 }]
    expect(footprintsOf(wide, 293, 2)).toHaveLength(1)
  })
})

describe("clampToFootprints", () => {
  const boxes = footprintsOf(SIZES, CELL, 4)

  it("leaves a box inside the allowed range alone", () => {
    expect(clampToFootprints({ width: 300, height: 250 }, boxes)).toEqual({ width: 300, height: 250 })
  })

  it("stops at the largest allowed box and at half the smallest", () => {
    expect(clampToFootprints({ width: 2000, height: 2000 }, boxes)).toEqual({ width: 446, height: 2 * ROW_HEIGHT + GAP })
    expect(clampToFootprints({ width: 0, height: 0 }, boxes)).toEqual({ width: 108, height: ROW_HEIGHT / 2 })
  })
})
