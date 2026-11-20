// Where the pointer puts the dragged tile in the order. The rects are a 4-column board at a fixed 216px
// cell: a column pitch of 230px and a row pitch of ROW_HEIGHT + GAP.

import { describe, expect, it } from "vitest"
import { computeLayout } from "../layout/compute"
import { columnCountForWidth, fallbackCellWidth, FALLBACK_WIDTH, GAP, ROW_HEIGHT } from "../layout/metrics"

import { insertionIndexAt, resolveCellWidth, type Rect } from "./targeting"

const CELL_WIDTH = 216
const COLUMN_PITCH = CELL_WIDTH + GAP
const ROW_PITCH = ROW_HEIGHT + GAP

const rect = (column: number, row: number, columns = 1, rows = 1): Rect => ({
  x: column * COLUMN_PITCH,
  y: row * ROW_PITCH,
  width: columns * CELL_WIDTH + (columns - 1) * GAP,
  height: rows * ROW_HEIGHT + (rows - 1) * GAP,
})

describe("insertionIndexAt", () => {
  // A 1x1 at the start, a 2x1 beside it and a 1x1 after that, then a 4x1 on its own row.
  const row = [rect(0, 0), rect(1, 0, 2), rect(3, 0), rect(0, 1, 4)]

  it("keeps the slot while the pointer is over it", () => {
    expect(insertionIndexAt({ x: 100, y: 90 }, row, 0)).toBe(0)
  })

  it("does not pass a tile on the same row until the pointer is past its centre", () => {
    // The 2x1 spans 230 to 676, so its centre is at 453.
    expect(insertionIndexAt({ x: 300, y: 90 }, row, 0)).toBe(0)
    expect(insertionIndexAt({ x: 453, y: 90 }, row, 0)).toBe(0)
    expect(insertionIndexAt({ x: 454, y: 90 }, row, 0)).toBe(1)
  })

  it("passes a tile going back the other way at its centre too", () => {
    expect(insertionIndexAt({ x: 500, y: 90 }, row, 2)).toBe(2)
    expect(insertionIndexAt({ x: 452, y: 90 }, row, 2)).toBe(1)
  })

  it("is not undone by the same pointer once the tiles have moved", () => {
    // After the 1x1 passes the 2x1 the order is [2x1, 1x1, 1x1, 4x1] and the 2x1 sits at the start.
    const passed = [rect(0, 0, 2), rect(2, 0), rect(3, 0), rect(0, 1, 4)]

    expect(insertionIndexAt({ x: 454, y: 90 }, passed, 1)).toBe(1)
  })

  it("compares tiles on another row top to bottom", () => {
    const below = row[3]
    const centre = below.y + below.height / 2

    expect(insertionIndexAt({ x: 40, y: centre - 1 }, row, 0)).toBe(0)
    expect(insertionIndexAt({ x: 40, y: centre + 1 }, row, 0)).toBe(3)
  })

  it("passes the whole of another row at once, so a wide tile lands above or below it", () => {
    // A 4x1 under a row of three small tiles, dragged up over the middle one.
    const stacked = [rect(0, 0), rect(1, 0), rect(2, 0), rect(0, 1, 4)]
    expect(insertionIndexAt({ x: 300, y: 80 }, stacked, 3)).toBe(0)

    // And a 1x1 dragged down over a row of two tiles.
    const rows = [rect(0, 0), rect(0, 1, 2), rect(2, 1, 2), rect(0, 2, 4)]
    expect(insertionIndexAt({ x: 100, y: ROW_PITCH + 120 }, rows, 0)).toBe(2)
  })

  it("goes to the end below the last row and to the start above the first", () => {
    expect(insertionIndexAt({ x: 40, y: 2 * ROW_PITCH + 20 }, row, 0)).toBe(3)
    expect(insertionIndexAt({ x: 40, y: -30 }, row, 2)).toBe(0)
  })

  it("keeps the slot over a gap between tiles", () => {
    expect(insertionIndexAt({ x: CELL_WIDTH + 5, y: 90 }, row, 2)).toBe(2)
  })
})

describe("resolveCellWidth", () => {
  it("uses the measured width once there is one", () => {
    expect(resolveCellWidth(244, 4)).toBe(244)
  })

  it("falls back to the same cell width the layout pass would use", () => {
    // DELIBERATE DIVERGENCE from WidgetBoardPanel.GetTargetCell, which uses
    // `FallbackWidth / columnCount` and forgets the gaps its own layout pass subtracts. A drag
    // started before the first measure then aimed at a grid wider than the one on screen and every
    // column past the first landed short. Reproducing that faithfully would mean shipping a known targeting bug.
    expect(resolveCellWidth(0, 4)).toBe((FALLBACK_WIDTH - 3 * GAP) / 4)
    expect(resolveCellWidth(0, 2)).toBe((FALLBACK_WIDTH - GAP) / 2)
    expect(resolveCellWidth(0, 1)).toBe(FALLBACK_WIDTH)
  })

  it("treats a negative measurement as no measurement", () => {
    expect(resolveCellWidth(-5, 4)).toBe(fallbackCellWidth(4))
  })

  it("agrees with the layout pass on an unmeasured board", () => {
    // The invariant the divergence above exists to establish, and the one worth guarding: the grid
    // a drag targets and the grid that gets drawn are the same grid. If these two ever disagree
    // again, a drag lands on the wrong column and nothing else in the suite would notice.
    for (const columnCount of [1, 2, 3, 4]) {
      const drawn = computeLayout(FALLBACK_WIDTH, [], -1, false)
      if (columnCountForWidth(FALLBACK_WIDTH) !== columnCount) continue
      expect(resolveCellWidth(0, columnCount)).toBe(drawn.cellWidth)
    }
  })
})
