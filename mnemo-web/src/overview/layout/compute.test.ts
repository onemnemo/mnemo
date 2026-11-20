// The board-level pass. Numbers here are derived from the desktop's own constants: at 906px the
// board is 4 columns of (906 - 3*14)/4 = 216px, so the horizontal cell pitch is 230 and the
// vertical pitch is ROW_HEIGHT + GAP.

import { describe, expect, it } from "vitest"

import {
  computeLayout,
  computePlacements,
  extentHeightForRows,
  placementsInOrder,
  readingOrder,
  reflowCells,
  settleOrder,
  type ChildDesc,
} from "./compute"
import { pack } from "./engine"
import { fallbackCellWidth, FALLBACK_WIDTH, GAP, ROW_HEIGHT } from "./metrics"

const PITCH = ROW_HEIGHT + GAP

function child(column: number, row: number, columns: number, rows: number): ChildDesc {
  return { column, row, size: { columns, rows } }
}

describe("computePlacements", () => {
  const children = [child(0, 0, 2, 1), child(3, 2, 1, 2), child(0, 0, 1, 1)]

  // The renderer sizes its columns in CSS and asks for placement by column count alone, so the two
  // entry points have to stay one algorithm. Anything that made them diverge would move tiles on
  // screen while every computeLayout test above stayed green.
  it.each([4, 2, 1])("agrees with computeLayout at %i columns", (columnCount) => {
    const width = { 4: 906, 2: 600, 1: 400 }[columnCount] as number

    expect(computePlacements(children, columnCount, -1)).toEqual(computeLayout(width, children, -1, false).placements)
  })

  it("carries the drag anchor through, like the width-based pass", () => {
    const pinned = [child(0, 0, 2, 1), child(0, 0, 2, 1)]

    expect(computePlacements(pinned, 4, 1)[1]).toEqual({ column: 0, row: 0, columnSpan: 2, rowSpan: 1 })
  })
})

describe("extentHeightForRows", () => {
  it("counts a gap between rows but none after the last", () => {
    expect(extentHeightForRows(1)).toBe(ROW_HEIGHT)
    expect(extentHeightForRows(3)).toBe(3 * ROW_HEIGHT + 2 * GAP)
  })

  it("is zero for a board with no rows, rather than a negative gap", () => {
    expect(extentHeightForRows(0)).toBe(0)
    expect(extentHeightForRows(-1)).toBe(0)
  })
})

describe("computeLayout rect math", () => {
  it("places a tile at its cell pitch and sizes it across the gaps it spans", () => {
    const { rects, cellWidth, columnCount } = computeLayout(906, [child(0, 0, 4, 2), child(1, 2, 2, 1)], -1, false)

    expect(columnCount).toBe(4)
    expect(cellWidth).toBe(216)
    expect(rects[1]).toEqual({ x: 230, y: 2 * PITCH, width: 446, height: ROW_HEIGHT })
  })

  it("adds the row gap into a multi-row height", () => {
    const { rects } = computeLayout(906, [child(0, 0, 1, 2)], -1, false)

    expect(rects[0]).toEqual({ x: 0, y: 0, width: 216, height: 2 * ROW_HEIGHT + GAP })
  })
})

describe("computeLayout extent", () => {
  it("reports the bottom of the lowest tile", () => {
    const { extentHeight, usedRows } = computeLayout(906, [child(0, 0, 1, 1), child(0, 1, 1, 1), child(0, 2, 1, 1)], -1, false)

    expect(extentHeight).toBe(extentHeightForRows(3))
    expect(usedRows).toBe(3)
  })

  it("adds a gap and one growth row in edit mode", () => {
    const { extentHeight, usedRows } = computeLayout(906, [child(0, 0, 1, 2)], -1, true)

    // Two rows of content, then the gap, then a full empty row to drop onto.
    expect(extentHeight).toBe(extentHeightForRows(3))
    // The growth row is height only; targeting still sees two used rows.
    expect(usedRows).toBe(2)
  })

  it("is zero for an empty board", () => {
    const { rects, placements, extentHeight, usedRows } = computeLayout(906, [], -1, false)

    expect(rects).toEqual([])
    expect(placements).toEqual([])
    expect(extentHeight).toBe(0)
    expect(usedRows).toBe(0)
  })

  it("gives an empty board in edit mode one row and no leading gap", () => {
    const { extentHeight } = computeLayout(906, [], -1, true)

    expect(extentHeight).toBe(ROW_HEIGHT)
  })
})

describe("computeLayout breakpoints", () => {
  it("switches column count at 720 and 420", () => {
    expect(computeLayout(720, [], -1, false).columnCount).toBe(4)
    expect(computeLayout(719, [], -1, false).columnCount).toBe(2)
    expect(computeLayout(420, [], -1, false).columnCount).toBe(2)
    expect(computeLayout(419, [], -1, false).columnCount).toBe(1)
  })

  it("honours stored coordinates at the widest breakpoint", () => {
    const children = [child(0, 0, 1, 3), child(3, 0, 1, 1), child(3, 1, 1, 1)]
    const { placements, extentHeight } = computeLayout(906, children, -1, false)

    expect(placements[0]).toEqual({ column: 0, row: 0, columnSpan: 1, rowSpan: 3 })
    expect(placements[1]).toEqual({ column: 3, row: 0, columnSpan: 1, rowSpan: 1 })
    expect(placements[2]).toEqual({ column: 3, row: 1, columnSpan: 1, rowSpan: 1 })
    expect(extentHeight).toBe(extentHeightForRows(3))
  })

  it("lets a stored gap fall away", () => {
    const { placements } = computeLayout(906, [child(0, 0, 1, 1), child(0, 3, 1, 1)], -1, false)

    expect(placements[1].row).toBe(1)
  })

  it("discards stored coordinates below the widest breakpoint and flow-packs instead", () => {
    const children = [child(0, 0, 1, 1), child(3, 2, 1, 1)]
    const { placements, rects, cellWidth, usedRows } = computeLayout(600, children, -1, false)

    // The second tile's stored (3,2) cannot exist in a 2-column grid, so it compacts up beside the
    // first one instead of leaving two empty rows.
    expect(cellWidth).toBe(293)
    expect(placements[0]).toEqual({ column: 0, row: 0, columnSpan: 1, rowSpan: 1 })
    expect(placements[1]).toEqual({ column: 1, row: 0, columnSpan: 1, rowSpan: 1 })
    expect(rects[1]).toEqual({ x: 307, y: 0, width: 293, height: ROW_HEIGHT })
    expect(usedRows).toBe(1)
  })

  it("clamps a span wider than the breakpoint's grid", () => {
    const { placements, rects } = computeLayout(600, [child(0, 0, 4, 1)], -1, false)

    expect(placements[0].columnSpan).toBe(2)
    expect(rects[0].width).toBe(600)
  })
})

describe("computeLayout anchor", () => {
  it("lets the anchor keep its cell at the widest breakpoint", () => {
    const children = [child(0, 0, 2, 1), child(0, 0, 2, 1)]
    const { placements } = computeLayout(906, children, 1, false)

    expect(placements[1]).toEqual({ column: 0, row: 0, columnSpan: 2, rowSpan: 1 })
    expect(placements[0]).toEqual({ column: 0, row: 1, columnSpan: 2, rowSpan: 1 })
  })

  it("ignores the anchor below the widest breakpoint, as the desktop does", () => {
    const children = [child(0, 0, 2, 1), child(0, 0, 2, 1)]
    const { placements } = computeLayout(600, children, 1, false)

    // Flow packing has no notion of a winning cell: child order decides, so the anchor does not
    // take row 0 away from index 0.
    expect(placements[0]).toEqual({ column: 0, row: 0, columnSpan: 2, rowSpan: 1 })
    expect(placements[1]).toEqual({ column: 0, row: 1, columnSpan: 2, rowSpan: 1 })
  })
})

describe("computeLayout degenerate widths", () => {
  // FALLBACK_WIDTH falls in the widest bucket, so an unmeasured board lays out as 4 columns of
  // (FALLBACK_WIDTH - 3 * GAP)/4 rather than collapsing to one column and re-flowing a frame later.
  it.each([0, -50, Number.NaN, Number.POSITIVE_INFINITY])("falls back to FALLBACK_WIDTH for width %s", (width) => {
    const { columnCount, cellWidth, rects } = computeLayout(width, [child(0, 0, 1, 1)], -1, false)

    expect(columnCount).toBe(4)
    expect(cellWidth).toBe(fallbackCellWidth(4))
    expect(rects[0]).toEqual({ x: 0, y: 0, width: (FALLBACK_WIDTH - 3 * GAP) / 4, height: ROW_HEIGHT })
  })
})

describe("reading order and reflow", () => {
  const tile = (instanceId: string, column: number, row: number, columns: number, rows: number) => ({
    instanceId,
    ...child(column, row, columns, rows),
  })

  it("reads top to bottom and then left to right", () => {
    const board = [tile("a", 2, 0, 2, 1), tile("b", 0, 1, 1, 1), tile("c", 0, 0, 2, 1)]

    expect(readingOrder(board, computePlacements(board, 4, -1))).toEqual(["c", "a", "b"])
  })

  it("packs a list densely in list order", () => {
    expect(reflowCells([{ columns: 2, rows: 1 }, { columns: 1, rows: 1 }, { columns: 4, rows: 1 }, { columns: 1, rows: 1 }])).toEqual([
      { column: 0, row: 0 },
      { column: 2, row: 0 },
      { column: 0, row: 1 },
      { column: 3, row: 0 },
    ])
  })

  it("lays a packed order out unchanged at the widest grid, so release keeps what the drag showed", () => {
    const sizes = [
      { columns: 1, rows: 1 },
      { columns: 2, rows: 2 },
      { columns: 1, rows: 2 },
      { columns: 4, rows: 1 },
      { columns: 3, rows: 1 },
      { columns: 1, rows: 1 },
      { columns: 2, rows: 1 },
    ]
    const board = sizes.map((size, i) => ({ instanceId: String(i), column: -1, row: -1, size }))
    const order = ["3", "0", "5", "1", "6", "2", "4"]

    const shown = placementsInOrder(board, order, 4)
    const committed = order.map((id) => shown[Number(id)])

    expect(committed).toEqual(pack(order.map((id) => sizes[Number(id)]), 4))
    const cells = reflowCells(order.map((id) => sizes[Number(id)]))
    const stored = order.map((id, k) => ({ ...cells[k], size: sizes[Number(id)] }))
    expect(computePlacements(stored, 4, -1)).toEqual(committed)
  })

  it("leaves no empty cell above any tile, at every width", () => {
    const sizes = [
      { columns: 1, rows: 1 },
      { columns: 2, rows: 1 },
      { columns: 1, rows: 1 },
      { columns: 4, rows: 1 },
      { columns: 1, rows: 1 },
    ]
    const board = sizes.map((size, i) => ({ instanceId: String(i), column: -1, row: -1, size }))

    for (const columnCount of [4, 2, 1]) {
      const shown = placementsInOrder(board, ["0", "1", "2", "3", "4"], columnCount)
      for (const p of shown) {
        if (p.row === 0) continue
        const above = shown.some(
          (q) => q !== p && q.row + q.rowSpan === p.row && q.column < p.column + p.columnSpan && p.column < q.column + q.columnSpan,
        )
        expect(above).toBe(true)
      }
    }
  })
})

describe("what a release commits", () => {
  const sized = (id: string, columns: number, rows = 1) => ({ instanceId: id, column: -1, row: -1, size: { columns, rows } })
  type Tile = ReturnType<typeof sized>
  const stored = (children: Tile[], settled: ReturnType<typeof settleOrder>) => {
    const byId = new Map(children.map((c) => [c.instanceId, c]))
    return settled.order.map((id, k) => ({ ...(byId.get(id) as Tile), ...settled.cells[k] }))
  }
  const at = (children: Tile[], placed: { column: number; row: number }[], id: string) => {
    const p = placed[children.findIndex((c) => c.instanceId === id)]
    return `${p.column},${p.row}`
  }

  it("lets a small tile be shown below a wide one at two columns", () => {
    const board = [sized("a", 3), sized("c", 1), sized("b", 2)]

    const shown = placementsInOrder(board, ["a", "b", "c"], 2)
    expect(["a", "b", "c"].map((id) => at(board, shown, id))).toEqual(["0,0", "0,1", "0,2"])
  })

  it("stores the dense four column pack and the order it reads in", () => {
    const board = [sized("a", 3), sized("b", 2), sized("c", 1)]

    const settled = settleOrder(board, ["a", "b", "c"])

    expect(settled.order).toEqual(["a", "c", "b"])
    expect(settled.cells).toEqual([{ column: 0, row: 0, columnSpan: 3, rowSpan: 1 }, { column: 3, row: 0, columnSpan: 1, rowSpan: 1 }, { column: 0, row: 1, columnSpan: 2, rowSpan: 1 }])
  })

  it("never stores a hole, whatever order a narrow drag asked for", () => {
    // A 2x1, a 1x1 and a 4x1: dropping the small one below the wide one at two columns.
    const board = [sized("a", 2), sized("b", 4), sized("c", 1)]

    const settled = settleOrder(board, ["a", "b", "c"])
    const laid = computePlacements(stored(board, settled), 4, -1)

    expect(settled.order).toEqual(["a", "c", "b"])
    expect(laid.map((p) => `${p.column},${p.row}`)).toEqual(["0,0", "2,0", "0,1"])
  })

  it("stores what the widest grid shows, and is stable, for any order of mixed sizes", () => {
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 200; round++) {
      const board = Array.from({ length: 2 + next(7) }, (_, i) => sized(String(i), 1 + next(4), 1 + (next(4) === 0 ? 1 : 0)))
      const order = board.map((c) => c.instanceId).sort(() => next(3) - 1)
      const settled = settleOrder(board, order)
      const shown = placementsInOrder(board, order, 4)
      const again = computePlacements(stored(board, settled), 4, -1)
      expect(again).toEqual(settled.order.map((id) => shown[board.findIndex((c) => c.instanceId === id)]))
      expect(settleOrder(stored(board, settled), settled.order).order).toEqual(settled.order)
    }
  })
})
